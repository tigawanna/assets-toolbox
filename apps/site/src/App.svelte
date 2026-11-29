<script lang="ts">
  import { capabilities, command, features, hero, links, stats, steps, tools } from "./lib/data";

  let dark = $state(document.documentElement.dataset.theme === "dark");
  let menuOpen = $state(false);
  let copied = $state(false);

  function toggleTheme() {
    dark = !dark;
    const next = dark ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("assets-toolbox-theme", next);
  }

  function closeMenu() {
    menuOpen = false;
  }

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command);
      copied = true;
      window.setTimeout(() => (copied = false), 1800);
    } catch {
      copied = false;
    }
  }
</script>

<header class="nav {menuOpen ? 'is-open' : ''}">
  <div class="shell nav-inner">
    <a class="brand" href="#top" onclick={closeMenu} aria-label="assets-toolbox home">
      <img src={hero.mark} alt="" />
      <span>assets-toolbox<sup>®</sup></span>
    </a>

    <nav class="nav-links" aria-label="Main navigation">
      <a href="#tools" onclick={closeMenu}>Tools</a>
      <a href="#showcase" onclick={closeMenu}>Showcase</a>
      <a href="#desktop" onclick={closeMenu}>Desktop</a>
      <a href="#workflow" onclick={closeMenu}>Workflow</a>
      <a href="#quickstart" onclick={closeMenu}>Quick start</a>
      <a class="mobile-only" href={links.github} target="_blank" rel="noreferrer">GitHub ↗</a>
    </nav>

    <div class="nav-actions">
      <button
        class="theme-btn mono"
        onclick={toggleTheme}
        aria-label={`Switch colour theme: ${dark ? "Light" : "Dark"}`}
      >
        {dark ? "Light" : "Dark"}
      </button>
      <a class="btn btn-solid nav-cta" href={links.github} target="_blank" rel="noreferrer">
        GitHub <span class="btn-arrow" aria-hidden="true">↗</span>
      </a>
      <button
        class="menu-toggle mono"
        onclick={() => (menuOpen = !menuOpen)}
        aria-expanded={menuOpen}
        aria-label={`Navigation menu: ${menuOpen ? "Close" : "Menu"}`}
      >
        {menuOpen ? "Close" : "Menu"}
      </button>
    </div>
  </div>
</header>

<main id="top">
  <section class="hero">
    <div class="hero-icon">
      <img src={hero.mark} alt="assets-toolbox app icon" loading="eager" />
    </div>

    <div class="hero-panel">
      <div class="shell hero-panel-inner">
        <h1>Every <span class="accent">asset</span> your product needs.</h1>
        <p>
          Brand kits, Expo icons, store screenshots, social previews, SVG editing, and UI sounds —
          locally or in the desktop app.
        </p>
        <div class="hero-actions">
          <a class="btn btn-solid" href="#tools">
            Explore the tools <span class="btn-arrow" aria-hidden="true">→</span>
          </a>
          <a class="btn btn-outline" href="#desktop">See the desktop app</a>
        </div>
      </div>
    </div>
  </section>

  <section class="capabilities" aria-label="How the tools run">
    <div class="shell">
      <ul class="mono">
        {#each capabilities as capability (capability)}
          <li>{capability}</li>
        {/each}
      </ul>
    </div>
  </section>

  <section class="section" id="tools">
    <div class="shell">
      <div class="section-head">
        <h2>Six tools, one job: ship the assets.</h2>
        <p>
          Pragmatic tools with only the features you need, so you build more without the heft of
          typical alternatives.
        </p>
      </div>

      <div class="tools-list">
        {#each tools as tool, i (tool.name)}
          <a
            class="tool-row"
            href={tool.href}
            target="_blank"
            rel="noreferrer"
           
          >
            <span class="tool-index mono">{String(i + 1).padStart(2, "0")}</span>
            <img class="tool-icon" src={tool.icon} alt="" loading="lazy" />
            <div class="tool-copy">
              <h3>{tool.name}</h3>
              <p>{tool.blurb}</p>
            </div>
            <span class="tool-meta mono">{tool.meta}</span>
            <span class="tool-arrow" aria-hidden="true">↗</span>
          </a>
        {/each}
      </div>
    </div>
  </section>

  <section class="section showcase" id="showcase">
    <div class="shell">
      <div class="section-head">
        <h2>Made to be looked at.</h2>
        <p>
          Six tools, one workspace. Here is what it actually looks like when you use them — real
          screens from the desktop app.
        </p>
      </div>

      <div class="feature-list">
        {#each features as feature, i (feature.title)}
          <article class="feature" class:reversed={i % 2 === 1}>
            <div class="feature-copy">
              <span class="feature-eyebrow mono">{String(i + 1).padStart(2, "0")} / {feature.tool}</span>
              <h3>{feature.title}</h3>
              <p>{feature.body}</p>
              <ul class="feature-points mono">
                {#each feature.points as point (point)}
                  <li>{point}</li>
                {/each}
              </ul>
            </div>
            <figure class="feature-shot">
              <img src={feature.image} alt={feature.alt} loading="lazy" />
              <figcaption class="mono">{feature.caption}</figcaption>
            </figure>
          </article>
        {/each}
      </div>
    </div>
  </section>

  <section class="numbers" id="why">
    <div class="shell">
      <div class="numbers-head">
        <h2>Free forever. Local by default.</h2>
        <p>
          Install once: the 15 MB binary barely takes up space. It keeps track of the assets you
          create across projects, so you can reuse and recycle them instead of redoing work on every
          new asset.
        </p>
      </div>
      <ul class="stats">
        {#each stats as stat (stat.value)}
          <li>
            <strong class:mono={stat.mono}>{stat.value}</strong>
            <span>{stat.label}</span>
          </li>
        {/each}
      </ul>
    </div>
  </section>

  <section class="section" id="desktop">
    <div class="shell desktop-grid">
      <div class="desktop-copy">
        <h2>One app. All six tools.</h2>
        <p>
          Built in Go with Wails and React for the UI, the app ships as a 15 MB binary that uses
          very little RAM and loads instantly.
        </p>
        <ul class="fact-list">
          <li><span>Built with</span><span>Go · Wails · React 19</span></li>
          <li><span>Binary</span><span>15 MB · Linux · Windows · macOS</span></li>
          <li><span>Theme</span><span>Light · Dark · Black · System · Custom</span></li>
        </ul>
      </div>
      <div class="desktop-visual">
        <div class="app-mark-card">
          <img src={hero.mark} alt="assets-toolbox app icon" loading="lazy" />
        </div>
        <span class="mono">Native binary · local data</span>
        <a class="btn btn-solid" href={links.releases} target="_blank" rel="noreferrer">
          View releases <span class="btn-arrow" aria-hidden="true">↗</span>
        </a>
      </div>
    </div>
  </section>

  <section class="section workflow" id="workflow">
    <div class="shell">
      <div class="section-head">
        <h2>From logo to launch.</h2>
        <p>A typical pass through the toolbox, from the first asset to the published listing.</p>
      </div>
      <div class="steps">
        {#each steps as step (step.number)}
          <div class="step">
            <img src={step.icon} alt="" loading="lazy" />
            <span class="step-number mono">{step.number}</span>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <section class="section quickstart" id="quickstart">
    <div class="shell quickstart-grid">
      <div class="quickstart-copy">
        <h2>Two commands from zero.</h2>
        <p>
          No account, no upload, no dashboard. Every tool runs against files in your own project
          directory.
        </p>
        <a class="text-link" href={links.desktopGuide} target="_blank" rel="noreferrer">
          Read the desktop guide <span aria-hidden="true">→</span>
        </a>
      </div>

      <div class="code-card">
        <div class="code-head mono">
          <span>Terminal</span>
          <span>~/my-app</span>
        </div>
        <pre><code>{#each command.split("\n") as line (line)}<span class="line"><span class="prompt" aria-hidden="true">$</span> {line}</span>{/each}</code></pre>
      </div>
    </div>
  </section>
</main>

<footer class="footer">
  <div class="shell">
    <div class="footer-top">
      <div>
        <p class="footer-brand">
          <img src={hero.mark} alt="" />
          assets-toolbox
        </p>
        <p>Local tools for the assets a product actually ships.</p>
      </div>
      <nav class="footer-links" aria-label="Footer navigation">
        <a href={links.github} target="_blank" rel="noreferrer">GitHub</a>
        <a href={links.npm} target="_blank" rel="noreferrer">npm</a>
        <a href={links.desktopGuide} target="_blank" rel="noreferrer">Docs</a>
        <a href="#top">Back to top ↑</a>
      </nav>
    </div>
    <div class="footer-wordmark" aria-hidden="true">assets-toolbox</div>
    <div class="footer-bottom mono">
      <span>© 2026 assets-toolbox</span>
      <span>Run locally · Ship anywhere</span>
    </div>
  </div>
</footer>

<div class="command-bar">
  <div class="shell command-bar-inner">
    <img src={hero.mark} alt="" />
    <span class="command-bar-note">Every tool runs against your project.</span>
    <code class="mono">npx @tigawanna/brand-assets</code>
    <button class="btn btn-solid" onclick={copyCommand} aria-live="polite">
      {copied ? "Copied" : "Copy command"}
    </button>
  </div>
</div>
