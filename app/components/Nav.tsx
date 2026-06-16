'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function Nav() {
  const path = usePathname();

  return (
    <header className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950/90 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-green-400" />
            </span>
            <span className="text-sm font-bold tracking-tight">Crypto Intelligence</span>
          </div>

          <nav className="flex items-center gap-1">
            <Link
              href="/"
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                path === '/'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              News Feed
            </Link>
            <Link
              href="/coins"
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                path === '/coins' || path?.startsWith('/coins/')
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Coin Signals
            </Link>
            <Link
              href="/predict"
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                path === '/predict'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Predictions
            </Link>
          </nav>
        </div>

        <span className="text-xs text-zinc-600 hidden sm:block">AI-powered · Live</span>
      </div>
    </header>
  );
}
