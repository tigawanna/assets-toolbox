import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";

const savedTheme = localStorage.getItem("assets-toolbox-theme");
document.documentElement.dataset.theme = savedTheme === "dark" ? "dark" : "light";

mount(App, { target: document.getElementById("app")! });
