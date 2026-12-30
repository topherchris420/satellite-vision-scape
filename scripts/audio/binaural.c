// Joyride's Web Audio render kernel. No allocator, libc, locks or imports.
// Build with scripts/audio/build.sh. See docs/JOYRIDE_AUDIO.md for the ABI.
#include <wasm_simd128.h>

#define API(name) __attribute__((export_name(#name)))
#define VOICES 32
#define BLOCK 128
#define RING 65536
#define MASK (RING-1)
#define TAPS 256
#define DIRS 710
#define FIELDS 16

// Two independently filtered paths per mono source: direct and first reflection.
static float ir[DIRS * (1 + 2 * TAPS)];
static float in[VOICES][BLOCK], out[2][BLOCK];
static float ctl[2*VOICES][FIELDS];
static float history[VOICES][RING];
static unsigned cursor, age[VOICES], source[VOICES];
static int length;
static float rate;
typedef struct {
    float delay, low;
    float samples[TAPS+BLOCK], kernel[TAPS];
} Ear;
typedef struct {
    unsigned id, cut;
    float shape[8], itd, pole, gain[2], slope;
    int prediction;
    Ear ear[2];
} Ray;
static Ray rays[2*VOICES];

API(inputs) float *inputs(void) { return &in[0][0]; }
API(outputs) float *outputs(void) { return &out[0][0]; }
API(filters) float *filters(void) { return ir; }
API(controls) float *controls(void) { return &ctl[0][0]; }
API(init) void init(int taps, float sampleRate) {
    length = taps;
    rate = sampleRate;
}

static inline float min(float a, float b) { return a < b ? a : b; }
static inline float max(float a, float b) { return a > b ? a : b; }

// Four-point fractional read. The extra common lag keeps even the near
// ear's last interpolation tap causal with the source right at the head.
static inline float sample(const float *ring, unsigned t, unsigned available, float d) {
    unsigned whole = (unsigned)d;
    if (whole > available) return 0;
    float f = d - whole;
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
static void convolve(float *y, const float *x, const float *h, int n) {
    for(int i=0;i<n;i+=16) {
        v128_t a=wasm_f32x4_splat(0), b=a, c=a, d=a;
        const float *p = x+i;
        for(int j=0;j<length;j++,p--) {
            v128_t k=wasm_f32x4_splat(h[j]);
            a=wasm_f32x4_add(a,wasm_f32x4_mul(k,wasm_v128_load(p)));
            b=wasm_f32x4_add(b,wasm_f32x4_mul(k,wasm_v128_load(p+4)));
            c=wasm_f32x4_add(c,wasm_f32x4_mul(k,wasm_v128_load(p+8)));
            d=wasm_f32x4_add(d,wasm_f32x4_mul(k,wasm_v128_load(p+12)));
        }
        wasm_v128_store(y+i,a);
        wasm_v128_store(y+i+4,b);
        wasm_v128_store(y+i+8,c);
        wasm_v128_store(y+i+12,d);
    }
}

static void render(int slot, int n, int update) {
    const float *p=ctl[slot];
    Ray *r=&rays[slot];
    unsigned id=(unsigned)p[0];
    if(!id) { r->id=0; return; }
    int start=id != r->id;
    int moved=start || r->cut!=(unsigned)p[7];
    int changed=start;
    const float *bank[4];
    if(update || start) {
        // Don't chase stale positions indefinitely when the display stalls.
        r->prediction=(int)(0.050f*rate);
        r->slope=p[2];
        for(int k=0;k<8;k++) {
            if (r->shape[k]!=p[8+k]) changed=1;
            r->shape[k]=p[8+k];
        }
        if(changed) {
            r->itd=0;
            for(int k=0;k<4;k++) {
                unsigned index=(unsigned)p[8+k];
                if (index>=DIRS) return;
                bank[k]=ir+index*(1+2*length);
                r->itd+=bank[k][0]*p[12+k];
            }
        }
    }
    float slope = r->prediction > 0 ? r->slope : 0;
    if (r->prediction>0) r->prediction-=n;
    float step=1.f/n;
    for(int e=0;e<2;e++) {
        Ear *ear=&r->ear[e];
        float *stream=ear->samples+length;
        float gain=p[4+e];
        float goal = max(3, min(RING-BLOCK-4, p[1] + (e ? 0.5f : -0.5f)*r->itd*p[6]));
        if(start) {
            ear->delay=goal;
            ear->low=0;
            for(int i=0;i<length;i++) ear->samples[i]=0;
        }
        float old=ear->delay, d=old, delta=goal-old;
        // For cuts, splice two read heads. Never accelerate through the space
        // between cameras. For motion, the slope of time-of-flight IS Doppler.
        int jump=moved || (update && __builtin_fabsf(delta)>0.022f*rate);
        if(jump) d=goal;
        float chase=update && !jump ? delta*step*0.45f : 0;
        float increment=max(-0.65f,min(0.65f,slope+max(-0.08f,min(0.08f,chase))));
        float low=ear->low;
        const float *ring=history[slot>>1];
        for(int i=0;i<n;i++) {
            unsigned t=cursor+i;
            unsigned valid=age[slot>>1]+i+1;
            float x=sample(ring,t,valid,d);
            float blend=(i+1)*step;
            if(jump && !start) {
                float prev=sample(ring,t,valid,old);
                x=prev+(x-prev)*blend;
            }
            float pole=start ? p[3] : r->pole+(p[3]-r->pole)*blend;
            low=x+pole*(low-x);
            stream[i]=low;
            d=max(3,min(RING-BLOCK-4,d+increment));
        }
        ear->delay=d;
        ear->low=low;
        float was[BLOCK], now[BLOCK];
        if(changed) {
            if(!start) convolve(was,stream,ear->kernel,n);
            interpolate(ear->kernel,bank,p+12,e);
        }
        convolve(now,stream,ear->kernel,n);
        float before=start ? gain : r->gain[e];
        for(int i=0;i<n;i++) {
            float mix=(i+1)*step;
            float v=changed && !start ? was[i]+(now[i]-was[i])*mix : now[i];
            out[e][i]+=v*(before+(gain-before)*mix);
        }
        r->gain[e]=gain;
        for(int i=0;i<length;i++) ear->samples[i]=ear->samples[i+n];
    }
    r->id=id;
    r->cut=(unsigned)p[7];
    r->pole=p[3];
}

API(mix) void mix(int n, int update) {
    if(length<4 || length>TAPS || n<1 || n>BLOCK) return;
    for(int i=0;i<n;i++) out[0][i]=out[1][i]=0;
    for(int k=0;k<VOICES;k++) {
        unsigned id=(unsigned)ctl[2*k][0];
        if(source[k]!=id) {
            source[k]=id;
            age[k]=0;
            rays[2*k].id=rays[2*k+1].id=0;
        }
        if(!id) continue;
        for(int i=0;i<n;i++) history[k][(cursor+i)&MASK]=in[k][i];
        render(2*k,n,update);
        render(2*k+1,n,update);
        if(age[k]<RING) age[k]+=n;
    }
    cursor+=n;
}
