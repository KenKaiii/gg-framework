import { Inter } from "next/font/google";

const inter = Inter({ subsets: ["latin"] });

export function Landing() {
  return (
    <main className={`${inter.className} min-h-screen bg-gray-50`}>
      <nav className="sticky top-0 backdrop-blur bg-white/70">
        <a className="text-blue-600 outline-none" href="/docs">
          Read the docs →
        </a>
      </nav>
      <h2 className="text-4xl font-bold">
        Build <span className="italic">faster</span> with us
      </h2>
      <p className="bg-gradient-to-r from-indigo-500 to-purple-600 bg-clip-text text-transparent">Gradient words</p>
      <p>{"Fast"} · {"Private"}</p>
      <div className="rounded-xl bg-white shadow transition-all hover:-translate-y-1 animate-bounce">✨ New</div>
      <span className="bg-red-50 text-red-600 text-[#123456]">Error</span>
    </main>
  );
}
