<script lang="ts">
  import { hero } from "../data";
  import type { LegalDocument, LegalPageKey } from "./types";

  let { doc, current }: { doc: LegalDocument; current: LegalPageKey } = $props();

  const base = import.meta.env.BASE_URL;
  const pages: { label: string; key: LegalPageKey; href: string }[] = [
    { label: "Privacy", key: "privacy", href: `${base}privacy/` },
    { label: "Terms", key: "terms", href: `${base}terms/` },
  ];

  type Segment = { text: string; href?: string };

  // Legal copy stays plain text with Markdown-style links, so no HTML is injected.
  function segments(body: string): Segment[] {
    const result: Segment[] = [];
    const pattern = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;
    let cursor = 0;
    for (const match of body.matchAll(pattern)) {
      const at = match.index ?? 0;
      if (at > cursor) result.push({ text: body.slice(cursor, at) });
      result.push({ text: match[1], href: match[2] });
      cursor = at + match[0].length;
    }
    if (cursor < body.length) result.push({ text: body.slice(cursor) });
    return result;
  }
</script>

<svelte:head>
  <title>{doc.title} · assets-toolbox</title>
  <meta name="description" content={doc.intro} />
</svelte:head>

<header class="legal-header">
  <div class="shell legal-header-inner">
    <a class="legal-brand" href={base} aria-label="assets-toolbox home">
      <img src={hero.mark} alt="" />
      <span>assets-toolbox<sup>®</sup></span>
    </a>
    <span class="mono legal-updated">Updated {doc.lastUpdated}</span>
  </div>
</header>

<nav class="legal-nav" aria-label="Legal documents">
  <div class="shell legal-nav-inner">
    {#each pages as page (page.key)}
      <a
        href={page.href}
        class="legal-tab"
        class:is-current={page.key === current}
        aria-current={page.key === current ? "page" : undefined}
      >
        {page.label}
      </a>
    {/each}
    <a class="legal-home mono" href={base}>← Back to assets-toolbox</a>
  </div>
</nav>

<main class="shell legal-main">
  <h1>{doc.title}</h1>
  <p class="legal-intro">{doc.intro}</p>

  <div class="legal-sections">
    {#each doc.sections as section (section.heading)}
      <section class="legal-section">
        <h2>{section.heading}</h2>
        <p class="legal-body">{#each segments(section.body) as part, i (i)}{#if part.href}<a href={part.href} target="_blank" rel="noreferrer">{part.text}</a>{:else}{part.text}{/if}{/each}</p>
      </section>
    {/each}
  </div>

  <div class="legal-end">
    <a href={base}>← Back to assets-toolbox</a>
  </div>
</main>

<style>
  .legal-header {
    border-bottom: 1px solid var(--line);
    background: var(--paper);
  }

  .legal-header-inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    min-height: 68px;
  }

  .legal-brand {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: -0.04em;
    white-space: nowrap;
  }

  .legal-brand img {
    width: 26px;
    height: 26px;
  }

  .legal-brand sup {
    position: relative;
    top: -0.65em;
    margin-left: 2px;
    font-size: 0.5rem;
    font-weight: 400;
  }

  .legal-updated {
    color: var(--muted);
    font-size: 0.68rem;
    letter-spacing: 0.04em;
    white-space: nowrap;
  }

  .legal-nav {
    border-bottom: 1px solid var(--line);
  }

  .legal-nav-inner {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-block: 12px;
  }

  .legal-tab {
    padding: 7px 16px;
    border-radius: 999px;
    color: var(--muted);
    font-size: 0.8rem;
  }

  .legal-tab:hover {
    color: var(--ink);
  }

  .legal-tab.is-current {
    background: var(--surface);
    color: var(--ink);
    font-weight: 500;
  }

  .legal-home {
    margin-left: auto;
    color: var(--muted);
    font-size: 0.68rem;
    letter-spacing: 0.04em;
  }

  .legal-home:hover {
    color: var(--accent);
  }

  .legal-main {
    max-width: 780px;
    padding-block: 72px 96px;
  }

  h1 {
    font-family: "Merriweather", Georgia, serif;
    font-size: clamp(2.2rem, 4.6vw, 3.2rem);
    font-weight: 300;
    line-height: 1.12;
    letter-spacing: -0.035em;
  }

  .legal-intro {
    margin-top: 20px;
    max-width: 62ch;
    color: var(--muted);
    font-size: 1rem;
  }

  .legal-sections {
    display: grid;
    gap: 44px;
    margin-top: 56px;
  }

  h2 {
    margin-bottom: 12px;
    font-family: "Merriweather", Georgia, serif;
    font-size: clamp(1.3rem, 2.2vw, 1.6rem);
    font-weight: 300;
    letter-spacing: -0.025em;
  }

  .legal-body {
    max-width: 68ch;
    color: var(--muted);
    line-height: 1.75;
  }

  .legal-body a {
    color: var(--accent);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .legal-end {
    margin-top: 64px;
    padding-top: 24px;
    border-top: 1px solid var(--line);
    color: var(--muted);
    font-size: 0.85rem;
  }

  .legal-end a:hover {
    color: var(--accent);
  }

  @media (max-width: 600px) {
    .legal-main {
      padding-block: 56px 72px;
    }

    .legal-updated,
    .legal-home {
      display: none;
    }
  }
</style>
