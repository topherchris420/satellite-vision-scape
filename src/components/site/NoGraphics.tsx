/** What a visitor sees where the site cannot be drawn: what is missing, and what to do about it. */
export function NoGraphics() {
  return (
    <main className="relative flex min-h-dvh items-end overflow-hidden bg-[#05090b] text-white">
      <img src="/mustang-drive.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#05090b] via-[#05090b]/70 to-transparent" />
      <section className="relative max-w-xl p-6 pb-10 sm:p-12">
        <h1 className="font-sans text-4xl font-light tracking-[-.04em] sm:text-5xl">Pine Gap needs 3D graphics.</h1>
        <p className="mt-4 font-sans text-[15px] leading-relaxed text-white/75">
          This browser isn&apos;t offering WebGL 2, which draws everything here. Turning on hardware acceleration in the
          browser&apos;s settings usually brings it back. Otherwise, try an up-to-date Chrome, Edge, Firefox or Safari, on
          a computer or a phone.
        </p>
        <div className="mt-6 flex flex-wrap gap-3 font-sans text-sm font-semibold">
          <button
            onClick={() => window.location.reload()}
            className="min-h-11 rounded-xl bg-sky-400 px-5 text-[#04121c] transition hover:bg-sky-300"
          >
            Try again
          </button>
          <a
            href="/joyride?watch=cinematic"
            className="inline-flex min-h-11 items-center rounded-xl border border-pink-300/40 px-5 text-pink-200 hover:bg-white/10"
          >
            Watch the Joyride trailers
          </a>
          <a
            href="/thesis"
            className="inline-flex min-h-11 items-center rounded-xl border border-white/25 px-5 text-white transition hover:bg-white/10"
          >
            Watch the animated introduction
          </a>
        </div>
      </section>
    </main>
  );
}
