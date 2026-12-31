<script lang="ts">
  import {
    capabilities,
    features,
    hero,
    installCommands,
    installer,
    links,
    stats,
    steps,
    tools,
  } from "./lib/data";
  import Credit from "./lib/credit/TigawannaCredit.svelte";
  import "./lib/credit/styles.css";

  let dark = $state(document.documentElement.dataset.theme === "dark");
  let menuOpen = $state(false);
  let copiedCommand = $state<string | null>(null);
  let copyTimer: number | undefined;

  function toggleTheme() {
    dark = !dark;
    const next = dark ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("assets-toolbox-theme", next);
  }

  function closeMenu() {
    menuOpen = false;
  }

  async function copyCommand(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      copiedCommand = key;
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => (copiedCommand = null), 1800);
    } catch {
      copiedCommand = null;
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
          A free app store and Play Store screenshot generator, icon editor, Expo icon and splash
          screen generator, and UI sound generator. Six local tools, no subscription.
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
          <div class="tool-row">
            <a class="tool-main" href={tool.href} target="_blank" rel="noreferrer">
              <span class="tool-index mono">{String(i + 1).padStart(2, "0")}</span>
              <img class="tool-icon" src={tool.icon} alt="" loading="lazy" />
              <div class="tool-copy">
                <h3>{tool.name}</h3>
                <p>{tool.blurb}</p>
              </div>
              <span class="tool-meta mono">{tool.meta}</span>
              <span class="tool-arrow" aria-hidden="true">↗</span>
            </a>
            <button
              class="tool-copy-btn mono"
              onclick={() => copyCommand(tool.command, `tool:${i}`)}
              aria-label="Copy command for {tool.name}"
            >
              {copiedCommand === `tool:${i}` ? "Copied" : "Copy cmd"}
            </button>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <section class="section showcase" id="showcase">
    <div class="shell">
      <div class="section-head">
        <h2>Made to be looked at.</h2>
        <p>
          Six tools, one workspace. Here is what it actually looks like when you use them: real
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
        <h3 class="install-title">Download the installer</h3>
        <p class="install-note">
          A small app that installs, updates and removes assets-toolbox for you.
          <a href={installer.help} target="_blank" rel="noreferrer">Opening it the first time</a>
        </p>
        <div class="installer-links">
          {#each installer.downloads as download (download.platform)}
            <a class="btn btn-outline" href={download.href}>
              {download.platform} <span class="btn-arrow" aria-hidden="true">↓</span>
            </a>
          {/each}
        </div>
        <h3 class="install-title">Or run one command on Linux or macOS</h3>
        <div class="desktop-install footer-cmd">
          <code class="mono"
            ><span class="prompt" aria-hidden="true">$</span> {installCommands[0]}</code
          >
          <button
            class="footer-copy mono"
            onclick={() => copyCommand(installCommands[0], "desktop")}
            aria-label="Copy {installCommands[0]}"
          >
            {copiedCommand === "desktop" ? "Copied" : "Copy"}
          </button>
        </div>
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
        <p>
          Icons, splash screens, OG cards, store shots, social checks, even a little sound. The bits
          that always take longer than you expect, handled in one pass.
        </p>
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
        <a href={links.issues} target="_blank" rel="noreferrer">Feedback</a>
        <a href={links.pulls} target="_blank" rel="noreferrer">Contribute</a>
        <a href={`${import.meta.env.BASE_URL}privacy/`}>Privacy</a>
        <a href={`${import.meta.env.BASE_URL}terms/`}>Terms</a>
        <a href="#top">Back to top ↑</a>
      </nav>
    </div>

    <div class="footer-get">
      <div class="footer-get-copy">
        <span class="mono">GET STARTED</span>
        <h2>Download the app, or run one tool.</h2>
        <p>
          Every tool runs against files in your own project. No account, no upload, no dashboard.
          Just a binary or a one-line command.
        </p>
        <div class="footer-get-actions">
          <a class="btn btn-solid" href={links.releases} target="_blank" rel="noreferrer">
            Download desktop <span class="btn-arrow" aria-hidden="true">↗</span>
          </a>
          <a class="btn btn-outline" href={links.newIssue} target="_blank" rel="noreferrer">
            Send feedback <span class="btn-arrow" aria-hidden="true">↗</span>
          </a>
          <a class="btn btn-outline" href={links.pulls} target="_blank" rel="noreferrer">
            Open a PR <span class="btn-arrow" aria-hidden="true">↗</span>
          </a>
        </div>
      </div>

      <div class="footer-code">
        <div class="footer-code-head mono">
          <span>Terminal · install &amp; npx commands</span>
          <span>one-click copy</span>
        </div>
        <div class="footer-command-list">
          {#each installCommands as line, i (line)}
            <div class="footer-cmd">
              <code class="mono"><span class="prompt" aria-hidden="true">$</span> {line}</code>
              <button
                class="footer-copy mono"
                onclick={() => copyCommand(line, `footer:${i}`)}
                aria-label="Copy {line}"
              >
                {copiedCommand === `footer:${i}` ? "Copied" : "Copy"}
              </button>
            </div>
          {/each}
        </div>
      </div>
    </div>

    <div class="footer-wordmark" aria-hidden="true">assets-toolbox</div>
    <div class="footer-bottom mono">
      <span>© 2026 assets-toolbox</span>
      <span>Run locally · Ship anywhere</span>
    </div>
  </div>
</footer>

<Credit />
