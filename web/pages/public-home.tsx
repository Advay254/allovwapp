import { PARENT_BRAND, PRODUCT_NAME, PUBLIC_DESCRIPTION, TAGLINE } from '@allov/shared';
import { Facets } from './home-art';

/** The public page. It states only what is true: a product in development. */
export function PublicHomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="relative overflow-hidden bg-gradient-to-br from-[#10276f] via-deep to-blue-600 pb-24 text-white">
        <Facets />
        <header className="relative mx-auto flex max-w-5xl items-center gap-3 px-5 py-4">
          <img src="/logo-symbol.svg" alt="" className="h-10 w-10 rounded-md bg-surface p-1.5" />
          <span className="font-extrabold">{PRODUCT_NAME}</span>
        </header>
        <main className="relative mx-auto max-w-5xl px-5 pt-12">
          <h1 className="max-w-xl text-4xl font-extrabold leading-tight md:text-5xl">{TAGLINE}</h1>
          <p className="mt-4 max-w-md text-base text-on-deep">{PUBLIC_DESCRIPTION}</p>
        </main>
      </div>
      <ul className="relative mx-auto -mt-12 grid w-full max-w-5xl gap-4 px-5 md:grid-cols-3">
        {[
          ['Link your number', 'Connect your own WhatsApp number to a server you run.'],
          ['Build with it', 'Use the REST API, signed webhooks and n8n nodes.'],
          ['Automate replies', 'Draw flows and let AI assistants connect over MCP.'],
        ].map(([title, text]) => (
          <li key={title} className="rounded-lg bg-surface p-5 shadow-pop">
            <h2 className="font-bold text-deep">{title}</h2>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ul>
      <footer className="mt-auto px-6 py-8 text-center text-sm text-muted">{PARENT_BRAND}</footer>
    </div>
  );
}
