import { mount } from "svelte";
import "./app.css";
import LegalPage from "./lib/legal/LegalPage.svelte";
import { privacyPolicy } from "./lib/legal/privacy";
import { termsOfService } from "./lib/legal/terms";
import type { LegalPageKey } from "./lib/legal/types";

const savedTheme = localStorage.getItem("assets-toolbox-theme");
document.documentElement.dataset.theme = savedTheme === "dark" ? "dark" : "light";

const current: LegalPageKey = document.body.dataset.legal === "terms" ? "terms" : "privacy";

mount(LegalPage, {
  target: document.getElementById("app")!,
  props: { doc: current === "terms" ? termsOfService : privacyPolicy, current },
});
