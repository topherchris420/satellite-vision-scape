// Joyride's Web Audio render kernel. No allocator, libc, locks or imports.
// Build with scripts/audio/build.sh. See docs/JOYRIDE_AUDIO.md for the ABI.
#include <wasm_simd128.h>

#define API(name) __attribute__((export_name(#name)))
#define VOICES 64
#define PATHS 5
#define BLOCK 128
#define RING 65536
#define MASK (RING-1)
#define TAPS 256
#define DIRS 711 // 710 measurements plus the estimated lower pole
#define FIELDS 36
#define AIR_ROWS 106 // two humidity presets, 0 to 208 metres in 4 m steps

// One mono history feeds direct, road, structure, edge and cabin arrivals.
static float ir[DIRS * (1 + 2 * TAPS)];
static float air[AIR_ROWS * (TAPS/4)];
static float in[VOICES][BLOCK], out[2][BLOCK];
static float ctl[PATHS*VOICES][FIELDS];
static float history[VOICES][RING];
static unsigned cursor, age[VOICES], source[VOICES];
static int length;
static float rate;
typedef struct {
    float low, pole, atmosphere, shape[8];
    int silence;
    float samples[TAPS+BLOCK], kernel[TAPS], previous[TAPS], blend;
} Ear;
typedef struct {
    // One double-precision propagation delay for both ears. A long
    // path can be 58,000 samples, while a head turn may move the read
    // point less than 0.001 samples per tick. Two float accumulators
    // would round those movements differently and drift apart.
    double delay;
    unsigned id, cut;
    float itd, offset, gain[2], slope, correction;
    int prediction;
    unsigned stamp;
    int remaining, fade, pending;
    float last, goal;
    Ear ear[2];
} Ray;
static Ray rays[PATHS*VOICES];

API(inputs) float *inputs(void) { return &in[0][0]; }
API(outputs) float *outputs(void) { return &out[0][0]; }
API(filters) float *filters(void) { return ir; }
API(atmosphere) float *atmosphere(void) { return air; }
API(airSize) int airSize(void) { return AIR_ROWS*(length/4); }
API(controls) float *controls(void) { return &ctl[0][0]; }
API(fields) int fields(void) { return PATHS*FIELDS; }
API(voices) int voices(void) { return VOICES; }
API(directions) int directions(void) { return DIRS; }
API(init) void init(int taps, float sampleRate) {
    length = taps;
    rate = sampleRate;
}

static inline float min(float a, float b) { return a < b ? a : b; }
static inline float max(float a, float b) { return a > b ? a : b; }

// The cubic reader needs at least two previous samples. Keep a third
// sample in hand for sources right at an ear.
static inline double bounded(double d) {
    return d<3 ? 3 : d>RING-BLOCK-4 ? RING-BLOCK-4 : d;
}

static inline float sample(const float *ring, unsigned t, unsigned available, double d) {
    d=bounded(d);
    unsigned whole = (unsigned)d;
    if (whole > available) return 0;
    float f = (float)(d - whole);
    unsigned i = t - whole;
    float a=ring[(i+1)&MASK], b=ring[i&MASK], c=ring[(i-1)&MASK], e=ring[(i-2)&MASK];
    // The first wavefront can arrive before all four neighbours exist.
    // Mask old slot contents without throwing away the attack of a new hit.
    if (whole+2 >= available) {
        e=0;
        if (whole+1 >= available) c=0;
        if (whole >= available) b=0;
    }
    return b + 0.5f*f*((c-a) + f*((2*a-5*b+4*c-e) + f*(3*(b-c)+e-a)));
}

// Interpolate four measured, time-aligned HRIRs. Delay is handled separately.
static inline void interpolate(float *dest, const float **bank, const float *weights, int ear) {
    int offset = 1 + length * ear;
    v128_t w0=wasm_f32x4_splat(weights[0]), w1=wasm_f32x4_splat(weights[1]);
    v128_t w2=wasm_f32x4_splat(weights[2]), w3=wasm_f32x4_splat(weights[3]);
    for(int i=0; i<length; i+=4) {
        int k = offset + i;
        v128_t a=wasm_f32x4_mul(wasm_v128_load(bank[0]+k),w0);
        v128_t b=wasm_f32x4_mul(wasm_v128_load(bank[1]+k),w1);
        v128_t c=wasm_f32x4_mul(wasm_v128_load(bank[2]+k),w2);
        v128_t d=wasm_f32x4_mul(wasm_v128_load(bank[3]+k),w3);
        wasm_v128_store(dest+i,wasm_f32x4_add(wasm_f32x4_add(a,b),wasm_f32x4_add(c,d)));
    }
}

// Compute sixteen consecutive output samples together. No startup latency
// for an FFT block. Padding at the end is only read for partial quanta.
// During a filter transition, use each input vector for both convolutions.
static inline void convolve(float *y, const float *x, const float *h, int n, int taps, const float *from, float *was) {
    for(int i=0;i<n;i+=16) {
        v128_t a=wasm_f32x4_splat(0), b=a, c=a, d=a;
        v128_t e=a, f=a, g=a, l=a;
        const float *p = x+i;
        for(int j=0;j<taps;j++,p--) {
            v128_t k=wasm_f32x4_splat(h[j]);
            a=wasm_f32x4_add(a,wasm_f32x4_mul(k,wasm_v128_load(p)));
            b=wasm_f32x4_add(b,wasm_f32x4_mul(k,wasm_v128_load(p+4)));
            c=wasm_f32x4_add(c,wasm_f32x4_mul(k,wasm_v128_load(p+8)));
            d=wasm_f32x4_add(d,wasm_f32x4_mul(k,wasm_v128_load(p+12)));
            if(was) {
                v128_t r=wasm_f32x4_splat(from[j]);
                e=wasm_f32x4_add(e,wasm_f32x4_mul(r,wasm_v128_load(p)));
                f=wasm_f32x4_add(f,wasm_f32x4_mul(r,wasm_v128_load(p+4)));
                g=wasm_f32x4_add(g,wasm_f32x4_mul(r,wasm_v128_load(p+8)));
                l=wasm_f32x4_add(l,wasm_f32x4_mul(r,wasm_v128_load(p+12)));
            }
        }
        if(was) {
            wasm_v128_store(was+i,e);
            wasm_v128_store(was+i+4,f);
            wasm_v128_store(was+i+8,g);
            wasm_v128_store(was+i+12,l);
        }
        wasm_v128_store(y+i,a);
        wasm_v128_store(y+i+4,b);
        wasm_v128_store(y+i+8,c);
        wasm_v128_store(y+i+12,d);
    }
}

// Fold the atmospheric response into the time-aligned ear filter on a
// pose change. This keeps one FIR per ear and the same latency, even for
// long diffracted paths. The ear bank already tapers over its final quarter.
static inline void absorb(float *kernel, float row) {
    if(!(row>0 && row<=AIR_ROWS-1)) return;
    int low=(int)row, high=low+(low+1<AIR_ROWS), taps=length/4;
    float mix=row-low;
    float h[TAPS/4], padded[TAPS+TAPS/4];
    for(int j=0;j<taps;j++) {
        float a=air[taps*low+j];
        h[j]=a+(air[taps*high+j]-a)*mix;
        padded[j]=0;
    }
    for(int j=0;j<length;j++) padded[taps+j]=kernel[j];
    for(int j=length;j%16;j++) padded[taps+j]=0;
    convolve(kernel,padded+taps,h,length,taps,0,0);
}

// The next n samples as a fraction of a transition still in progress.
static inline float portion(int *left, int n) {
    if(*left<=n) {
        *left=0;
        return 1.f;
    }
    float part=(float)n/(*left);
    *left-=n;
    return part;
}

// A display update can span a dozen audio blocks. Spread a turn over
// the observed interval, predicting 3/4 of its change to limit tracking
// lag. Cap the prediction at 145 microseconds per ear. A cut or a gap
// over 50 ms invalidates the previous trajectory.
static inline void aim(Ray *r, float point, int n, int jump) {
    unsigned span=cursor-r->stamp;
    r->stamp=cursor;
    int reset=jump || span>0.050f*rate;
    r->remaining=jump ? n : (int)max(n,min(0.033f*rate,(float)span));
    float difference=point-r->last;
    float limit=0.000145f*rate;
    float forecast=max(-limit,min(limit,0.75f*difference));
    float bound=max(0.00036f*rate,__builtin_fabsf(point));
    r->goal=reset ? point : max(-bound,min(bound,point+forecast));
    r->last=point;
    // Crossfade large spectral changes more slowly. At very high sample
    // rates the filters already cost four times as much per second.
    float motion=__builtin_fabsf(difference);
    int blocks=rate>64000 || motion<rate*0.000002f ? 1 :
               motion<rate*0.000006f ? 2 : 4;
    r->fade=jump ? n : (int)max(n,min(n*blocks,(float)span));
}

static void render(int slot, int voice, int n, int update) {
    const float *p=ctl[slot];
    Ray *r=&rays[slot];
    unsigned id=(unsigned)p[0];
    if(!id && !r->id) return;
    // A path leaving the audible set gets one final fade, never a step to zero.
    int end=!id;
    if(end) update=0;
    int start=id && id != r->id;
    int moved=start || (!end && r->cut!=(unsigned)p[7]);
    if(update || start) {
        // Don't chase stale positions indefinitely when the display stalls.
        r->prediction=(int)(0.050f*rate);
        r->slope=p[2];
        // Timing stays head-centred even when each pinna sees a different
        // direction. p[18] corrects only for the curvature of the close wave.
        r->itd=0;
        for(int k=0;k<4;k++) {
            unsigned index=(unsigned)p[8+k];
            if (index>=DIRS) return;
            r->itd+=ir[index*(1+2*length)]*p[12+k];
        }
    }
    // Control packets arrive at display rate, quantised to audio blocks. Steer
    // the common read head gently over 32 ms instead of stepping the pitch on
    // every packet. Changes in ear separation are steered independently.
    float delta=(float)(p[1]-r->delay);
    int jump=moved || (update && __builtin_fabsf(delta)>0.022f*rate);
    if (jump) r->correction=0;
    else if (update) r->correction=max(-0.05f,min(0.05f,delta/(0.032f*rate)));
    float slope = r->prediction > 0 ? r->slope+r->correction : 0;
    // The measured and near-field ITDs are arrival-time differences.
    // The delay line reads *source* samples. Convert to its time scale,
    // or Doppler would also stretch the apparent width of the head.
    float readRate = r->prediction > 0 ? 1.f-r->slope : 1.f;
    if (r->prediction>0) r->prediction-=n;
    float morph=1.f;
    if(!end) {
        float point=0.5f*readRate*(r->itd*p[6]+p[18]);
        if(update || start) aim(r,point,n,jump);
        if(r->prediction<=0 && r->goal!=point) {
            // A stalled display cannot leave us facing a prediction.
            r->goal=point;
            r->remaining=(int)(0.012f*rate);
        }
        morph=portion(&r->fade,n);
    }
    float offset=end ? r->offset : r->offset+(r->goal-r->offset)*portion(&r->remaining,n);
    double centre=jump ? p[1] : r->delay;
    // At high rates the long filters and short quanta can make one pose
    // update disproportionately costly. Stagger only the spectral refresh.
    // Propagation, ear timing, first arrivals and cuts stay immediate.
    if(update || start) r->pending=1;
    int refresh=r->pending && !end &&
        (rate<=64000 || jump || ((slot ^ (cursor>>7)) & 3)==0);
    if(refresh) r->pending=0;
    float step=1.f/n;
    for(int e=0;e<2;e++) {
        Ear *ear=&r->ear[e];
        float targetPole=end ? ear->pole : ((e && p[16]>0) ? p[16] : p[3]);
        if(!start) targetPole=ear->pole+(targetPole-ear->pole)*morph;
        const float *shape=p+(p[17] ? 20+8*e : 8);
        int changed=start;
        if(refresh) {
            if(ear->atmosphere!=p[19]) changed=1;
            ear->atmosphere=p[19];
            for(int k=0;k<8;k++) {
                if (ear->shape[k]!=shape[k]) changed=1;
                ear->shape[k]=shape[k];
            }
        }
        float *stream=ear->samples+length;
        float gain=end ? 0 : p[4+e];
        float sign=e ? 1 : -1;
        if(start) {
            ear->low=0;
            ear->silence=length;
            for(int i=0;i<length;i++) ear->samples[i]=0;
        }
        // Re-anchor both ears at every block. For camera cuts, splice
        // two read heads instead of accelerating between viewpoints.
        double old=r->delay+sign*r->offset;
        double d=jump ? centre+sign*offset : old;
        float turn=jump ? 0 : sign*(offset-r->offset)*step;
        double increment=(double)slope+turn;
        if(increment<-.9) increment=-.9;
        if(increment>.9) increment=.9;
        float low=ear->low, energy=0;
        const float *ring=history[voice];
        for(int i=0;i<n;i++) {
            unsigned t=cursor+i;
            unsigned valid=age[voice]+i+1;
            float x=sample(ring,t,valid,d);
            float blend=(i+1)*step;
            if(jump && !start) {
                float prev=sample(ring,t,valid,old);
                x=prev+(x-prev)*blend;
            }
            float pole=start ? targetPole : ear->pole+(targetPole-ear->pole)*blend;
            low=x+pole*(low-x);
            stream[i]=low;
            energy+=low*low;
            d+=increment;
        }
        ear->low=low;
        ear->pole=targetPole;
        // An occupied slot may be waiting for an arrival or for a distant
        // echo to drain. Skip FIR work only after the entire previous window
        // and this block are below -160 dBFS. Keep advancing both read heads.
        int quiet=energy<1.e-16f;
        int empty=quiet && ear->silence>=length;
        if(!quiet) ear->silence=0;
        else if(!empty) ear->silence+=n;
        float was[BLOCK], now[BLOCK];
        if(changed) {
            const float *bank[4];
            for(int k=0;k<4;k++) {
                unsigned index=(unsigned)shape[k];
                if(index>=DIRS) return;
                bank[k]=ir+index*(1+2*length);
            }
            if(!start) {
                // An early packet can interrupt a crossfade. Start the
                // next transition from the actual response at this sample.
                if(ear->blend==1.f) {
                    for(int j=0;j<length;j++) ear->previous[j]=ear->kernel[j];
                } else {
                    for(int j=0;j<length;j++)
                        ear->previous[j] += (ear->kernel[j]-ear->previous[j])*ear->blend;
                }
            }
            interpolate(ear->kernel,bank,shape+4,e);
            absorb(ear->kernel,ear->atmosphere);
            ear->blend=start ? 1.f : 0.f;
        }
        float before=start ? (age[voice] ? 0 : gain) : r->gain[e];
        float from=ear->blend;
        ear->blend=morph==1.f?1.f:from+(1.f-from)*morph;
        if(!empty) {
            if(from<1.f) convolve(now,stream,ear->kernel,n,length,ear->previous,was);
            else convolve(now,stream,ear->kernel,n,length,0,0);
            for(int i=0;i<n;i++) {
                float mix=(i+1)*step;
                float weight=from+(ear->blend-from)*mix;
                float v=from<1.f ? was[i]+(now[i]-was[i])*weight : now[i];
                out[e][i]+=v*(before+(gain-before)*mix);
            }
        }
        r->gain[e]=gain;
        for(int i=0;i<length;i++) ear->samples[i]=ear->samples[i+n];
    }
    r->id=id;
    r->cut=(unsigned)p[7];
    r->delay=bounded(centre+n*(double)slope);
    r->offset=offset;
}

API(mix) void mix(int n, int update) {
    if(length<4 || length>TAPS || n<1 || n>BLOCK) return;
    for(int i=0;i<n;i++) out[0][i]=out[1][i]=0;
    for(int k=0;k<VOICES;k++) {
        unsigned id=(unsigned)ctl[PATHS*k][0];
        if(source[k]!=id) {
            source[k]=id;
            age[k]=0;
            for(int j=0;j<PATHS;j++) rays[PATHS*k+j].id=0;
        }
        if(!id) continue;
        for(int i=0;i<n;i++) history[k][(cursor+i)&MASK]=in[k][i];
        for(int j=0;j<PATHS;j++) render(PATHS*k+j,k,n,update);
        if(age[k]<RING) age[k]+=n;
    }
    cursor+=n;
}
