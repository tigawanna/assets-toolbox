import {
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { PerformanceSettings } from "../modules/telemetry/PerformanceSettings";
import { VersionSettings } from "../modules/releases/VersionSettings";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eclipse,
  HardDrive,
  Maximize2,
  Monitor,
  Moon,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  ScrollText,
  SlidersHorizontal,
  Sun,
  Trash2,
  Type,
  X,
} from "lucide-react";

import {
  applyCustomTheme,
  deleteCustomTheme,
  getCustomTheme,
  saveCustomTheme,
  updateCustomTheme,
  useCustomThemes,
} from "../lib/custom-themes";

import { ProjectIdChip } from "../components/ProjectIdChip";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { isProjectId } from "../lib/projects/types";
import {
  DEFAULT_ACCENTS,
  DEFAULT_BACKGROUNDS,
  DEFAULT_PRIMARIES,
  DEFAULT_TEXTS,
  DEFAULT_TEXT_SCALE,
  DEFAULT_UI_SCALE,
  SCALE_MAX,
  SCALE_MIN,
  SCALE_STEP,
  THEME_LABELS,
  cancelColorEdits,
  clampScale,
  commitColorEdits,
  hasColorEdits,
  isSystemDefault,
  resetAppearance,
  resolveTheme,
  setAccent,
  setBackground,
  setPrimary,
  setTextColor,
  setTextScale,
  setThemeMode,
  setUiScale,
  useAppearance,
  type CustomTheme,
  type ThemeMode,
} from "../lib/theme";
import "./settings.css";

type IconComponent = ComponentType<{
  size?: number;
  strokeWidth?: number;
  "aria-hidden"?: boolean;
}>;

const THEME_OPTIONS: ReadonlyArray<{
  mode: ThemeMode;
  label: string;
  hint: string;
  icon: IconComponent;
}> = [
  { mode: "light", label: "Light", hint: "Bright and crisp", icon: Sun },
  { mode: "dark", label: "Dark", hint: "Easy on the eyes", icon: Moon },
  { mode: "black", label: "Pitch black", hint: "True black, OLED friendly", icon: Eclipse },
  { mode: "system", label: "System", hint: "Follow your device", icon: Monitor },
];

/** The rainbow, so no two quick picks look alike. */
const PRIMARY_PRESETS: ReadonlyArray<{ name: string; color: string }> = [
  { name: "Red", color: "#dc2626" },
  { name: "Orange", color: "#ea580c" },
  { name: "Yellow", color: "#eab308" },
  { name: "Green", color: "#16a34a" },
  { name: "Blue", color: "#2563eb" },
  { name: "Indigo", color: "#4338ca" },
  { name: "Violet", color: "#9333ea" },
];

interface ScaleControlProps {
  id: string;
  title: string;
  description: string;
  icon: IconComponent;
  value: number;
  defaultValue: number;
  onChange: (value: number) => void;
}

function ScaleControl({
  id,
  title,
  description,
  icon: Icon,
  value,
  defaultValue,
  onChange,
}: ScaleControlProps) {
  const percent = Math.round(value * 100);

  return (
    <div className="settings-scale">
      <div className="settings-scale-head">
        <span className="settings-scale-icon" aria-hidden="true">
          <Icon size={16} strokeWidth={1.8} />
        </span>
        <div className="settings-scale-copy">
          <label htmlFor={id}>{title}</label>
          <p>{description}</p>
        </div>
        <output htmlFor={id} className="settings-scale-value">
          {percent}%
        </output>
      </div>
      <div className="settings-scale-controls">
        <button
          type="button"
          className="settings-step"
          aria-label={`Decrease ${title.toLowerCase()}`}
          disabled={value <= SCALE_MIN}
          onClick={() => onChange(clampScale(value - SCALE_STEP))}
        >
          −
        </button>
        <input
          id={id}
          className="settings-range"
          type="range"
          min={SCALE_MIN}
          max={SCALE_MAX}
          step={SCALE_STEP}
          value={value}
          aria-valuetext={`${percent} percent`}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <button
          type="button"
          className="settings-step"
          aria-label={`Increase ${title.toLowerCase()}`}
          disabled={value >= SCALE_MAX}
          onClick={() => onChange(clampScale(value + SCALE_STEP))}
        >
          +
        </button>
      </div>
      <div className="settings-scale-meta">
        <span>{Math.round(SCALE_MIN * 100)}%</span>
        <button
          type="button"
          className="settings-scale-default"
          disabled={value === defaultValue}
          onClick={() => onChange(defaultValue)}
        >
          Reset to {Math.round(defaultValue * 100)}%
        </button>
        <span>{Math.round(SCALE_MAX * 100)}%</span>
      </div>
    </div>
  );
}

function SystemLink({
  kind,
  projectId,
  icon,
  title,
  description,
}: {
  kind: "logs" | "storage";
  projectId?: string;
  icon: ReactNode;
  title: string;
  description: string;
}) {
  const body = (
    <>
      <span className="settings-system-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="settings-system-copy">
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />
    </>
  );

  if (projectId !== undefined && isProjectId(projectId)) {
    return (
      <Link
        to={kind === "logs" ? "/projects/$projectId/logs" : "/projects/$projectId/storage"}
        params={{ projectId }}
        className="settings-system-link"
      >
        {body}
      </Link>
    );
  }
  return (
    <Link to={kind === "logs" ? "/logs" : "/storage"} className="settings-system-link">
      {body}
    </Link>
  );
}

/** The shared appearance UI, mounted by both the global and project routes. */
function SettingsView({ back, projectId }: { back: ReactNode; projectId?: string }) {
  const appearance = useAppearance();
  const savedThemes = useCustomThemes();
  const [themeName, setThemeName] = useState("");
  const [creatingTheme, setCreatingTheme] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const cancelRenameRef = useRef(false);
  const atDefaults = isSystemDefault(appearance);
  const resolved = resolveTheme(appearance);
  const currentAccent = appearance.accent ?? DEFAULT_ACCENTS[resolved];
  const currentPrimary = appearance.primary ?? DEFAULT_PRIMARIES[resolved];
  const currentBackground = appearance.background ?? DEFAULT_BACKGROUNDS[resolved];
  const currentText = appearance.text ?? DEFAULT_TEXTS[resolved];
  const activeTheme = getCustomTheme(appearance.activeThemeId);
  const currentColors = {
    accent: currentAccent,
    primary: currentPrimary,
    background: currentBackground,
    text: currentText,
  };
  // Save and Cancel wake up only once a colour has changed since the user
  // started; Cancel puts back what was there.
  const colorsChanged = hasColorEdits(appearance);
  const activeThemeDirty = activeTheme !== undefined && colorsChanged;
  let modeHint = `Using ${THEME_LABELS[resolved]} theme.`;
  if (appearance.mode === "custom") {
    modeHint = `Using your ${activeTheme?.name ?? "custom"} theme.`;
  } else if (appearance.mode === "system") {
    modeHint = `System is currently ${THEME_LABELS[resolved]}.`;
  }

  function handleSaveTheme(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const created = saveCustomTheme({ ...currentColors, name: themeName });
    if (created === null) return;
    applyCustomTheme(created);
    setThemeName("");
    setCreatingTheme(false);
  }

  function handleUpdateTheme(theme: CustomTheme): void {
    updateCustomTheme(theme.id, { ...currentColors, name: theme.name });
    commitColorEdits();
  }

  function handleCancelColors(): void {
    cancelColorEdits();
    setThemeName("");
    setCreatingTheme(false);
  }

  function handleDeleteTheme(id: string): void {
    deleteCustomTheme(id);
    // Deleting the theme you are wearing drops you back to a built-in mode.
    if (appearance.activeThemeId === id) setThemeMode("system");
  }

  function startRename(theme: CustomTheme): void {
    setRenamingId(theme.id);
    setRenameDraft(theme.name);
  }

  function finishRename(theme: CustomTheme): void {
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false;
      cancelRename();
      return;
    }
    const name = renameDraft.trim();
    if (name && name !== theme.name) updateCustomTheme(theme.id, { ...theme, name });
    setRenamingId(null);
    setRenameDraft("");
  }

  function cancelRename(): void {
    setRenamingId(null);
    setRenameDraft("");
  }

  function openCustomThemes(): void {
    setCreatingTheme(true);
    document
      .getElementById("settings-custom-themes")
      ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <section className="settings-page">
      <ToolHeader
        icon={<SlidersHorizontal size={18} strokeWidth={1.8} aria-hidden="true" />}
        title="Settings"
        description="appearance · make the workspace yours"
        actions={
          <>
            {back}
            {projectId !== undefined && isProjectId(projectId) ? (
              <ProjectIdChip projectId={projectId} compact />
            ) : null}
            <ToolHeaderButton onClick={resetAppearance} disabled={atDefaults}>
              <RotateCcw size={14} aria-hidden="true" />
              Reset to system defaults
            </ToolHeaderButton>
          </>
        }
      />

      <div className="settings-grid">
        <section className="settings-card">
          <div className="settings-card-head">
            <p className="settings-eyebrow">Appearance</p>
            <h2>Theme</h2>
            <p>
              Pick a look for the desktop workspace. System follows your device and updates live.
            </p>
          </div>

          <fieldset className="settings-fieldset">
            <legend className="settings-field-label">Theme</legend>
            <div className="settings-theme-options">
              {THEME_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = appearance.mode === option.mode;
                return (
                  <label
                    key={option.mode}
                    className="settings-theme-option"
                    data-selected={selected}
                  >
                    <input
                      type="radio"
                      name="theme-mode"
                      value={option.mode}
                      checked={selected}
                      onChange={() => setThemeMode(option.mode)}
                    />
                    <Icon size={18} strokeWidth={1.7} aria-hidden={true} />
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <p className="settings-hint" role="status">
            {modeHint}
          </p>
          <button type="button" className="settings-custom-link" onClick={openCustomThemes}>
            Build your own custom theme
            <ArrowRight size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </section>

        <section className="settings-card">
          <div className="settings-card-head">
            <p className="settings-eyebrow">Readability</p>
            <h2>Size</h2>
            <p>Scale the whole interface, or grow text without changing the layout around it.</p>
          </div>

          <ScaleControl
            id="settings-ui-scale"
            title="Scale everything"
            description="Enlarges text, controls and spacing together."
            icon={Maximize2}
            value={appearance.uiScale}
            defaultValue={DEFAULT_UI_SCALE}
            onChange={setUiScale}
          />
          <ScaleControl
            id="settings-text-scale"
            title="Scale text only"
            description="Enlarges font sizes while keeping the layout as-is."
            icon={Type}
            value={appearance.textScale}
            defaultValue={DEFAULT_TEXT_SCALE}
            onChange={setTextScale}
          />
        </section>

        <section className="settings-card settings-accent-card" id="settings-custom-themes">
          <div className="settings-card-head">
            <p className="settings-eyebrow">Identity</p>
            <h2>Colors</h2>
            <p>
              Accent colours text, badges and focus rings. Primary sets the fill of action buttons
              and picks readable text for it automatically. Change either one without touching the
              other. Background and text reshape the rest of the palette.
            </p>
          </div>

          <div className="settings-custom-config">
            <div className="settings-swatch-row" role="group" aria-label="Primary color presets">
              {PRIMARY_PRESETS.map((preset) => {
                const selected = appearance.primary?.toLowerCase() === preset.color;
                return (
                  <button
                    key={preset.color}
                    type="button"
                    className="settings-swatch"
                    data-selected={selected}
                    style={{ "--swatch": preset.color } as CSSProperties}
                    title={preset.name}
                    aria-label={`${preset.name} primary`}
                    aria-pressed={selected}
                    onClick={() => setPrimary(preset.color)}
                  />
                );
              })}
              <button
                type="button"
                className="settings-swatch settings-swatch-default"
                title="Use the theme's default primary"
                aria-label="Use theme default primary"
                aria-pressed={appearance.primary === null}
                data-selected={appearance.primary === null}
                onClick={() => setPrimary(null)}
              >
                <Palette size={14} aria-hidden="true" />
              </button>
            </div>

            <div className="settings-color-grid">
              <div className="settings-color-row">
                <label className="settings-color-field">
                  <span>Accent</span>
                  <input
                    type="color"
                    value={currentAccent}
                    aria-label="Custom accent color"
                    onChange={(event) => setAccent(event.target.value)}
                  />
                  <code>{currentAccent.toUpperCase()}</code>
                </label>
                <button
                  type="button"
                  className="settings-color-reset"
                  disabled={appearance.accent === null}
                  onClick={() => setAccent(null)}
                >
                  Theme default
                </button>
              </div>

              <div className="settings-color-row">
                <label className="settings-color-field">
                  <span>Primary</span>
                  <input
                    type="color"
                    value={currentPrimary}
                    aria-label="Custom primary button color"
                    onChange={(event) => setPrimary(event.target.value)}
                  />
                  <code>{currentPrimary.toUpperCase()}</code>
                </label>
                <button
                  type="button"
                  className="settings-color-reset"
                  disabled={appearance.primary === null}
                  onClick={() => setPrimary(null)}
                >
                  Theme default
                </button>
              </div>

              <div className="settings-color-row">
                <label className="settings-color-field">
                  <span>Background</span>
                  <input
                    type="color"
                    value={currentBackground}
                    aria-label="Custom background color"
                    onChange={(event) => setBackground(event.target.value)}
                  />
                  <code>{currentBackground.toUpperCase()}</code>
                </label>
                <button
                  type="button"
                  className="settings-color-reset"
                  disabled={appearance.background === null}
                  onClick={() => setBackground(null)}
                >
                  Theme default
                </button>
              </div>

              <div className="settings-color-row">
                <label className="settings-color-field">
                  <span>Text</span>
                  <input
                    type="color"
                    value={currentText}
                    aria-label="Custom text color"
                    onChange={(event) => setTextColor(event.target.value)}
                  />
                  <code>{currentText.toUpperCase()}</code>
                </label>
                <button
                  type="button"
                  className="settings-color-reset"
                  disabled={appearance.text === null}
                  onClick={() => setTextColor(null)}
                >
                  Theme default
                </button>
              </div>
            </div>
            <div className="settings-custom-actions">
              {activeTheme ? (
                <button
                  type="button"
                  className="settings-update-button"
                  disabled={!activeThemeDirty}
                  title={
                    activeThemeDirty
                      ? `Save your changes to ${activeTheme.name}`
                      : `${activeTheme.name} is already saved`
                  }
                  onClick={() => handleUpdateTheme(activeTheme)}
                >
                  {activeThemeDirty ? <Check size={14} aria-hidden="true" /> : null}
                  {activeThemeDirty
                    ? `Save changes to “${activeTheme.name}”`
                    : `“${activeTheme.name}” saved`}
                </button>
              ) : null}
              <button
                type="button"
                className="settings-new-theme"
                disabled={!colorsChanged || creatingTheme}
                onClick={() => {
                  setThemeName("");
                  setCreatingTheme(true);
                }}
              >
                <Plus size={14} aria-hidden="true" />
                Save as a new theme
              </button>
              <button
                type="button"
                className="settings-discard-button"
                disabled={!colorsChanged}
                onClick={handleCancelColors}
              >
                <X size={14} aria-hidden="true" />
                Cancel
              </button>
              <button
                type="button"
                className="settings-reset-inline"
                disabled={atDefaults}
                onClick={resetAppearance}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Reset to system defaults
              </button>
              {activeThemeDirty && activeTheme ? (
                <p className="settings-dirty-hint" role="status">
                  Unsaved changes to “{activeTheme.name}”. Switching themes discards them.
                </p>
              ) : null}
            </div>

            {creatingTheme && (
              <form className="settings-theme-builder" onSubmit={handleSaveTheme}>
                <label className="settings-builder-label" htmlFor="settings-theme-name">
                  Name your theme
                </label>
                <div className="settings-save-row">
                  <input
                    id="settings-theme-name"
                    className="settings-save-input"
                    type="text"
                    placeholder="e.g. Forest, Moonlight"
                    maxLength={40}
                    autoFocus
                    value={themeName}
                    onChange={(event) => setThemeName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setCreatingTheme(false);
                    }}
                  />
                  <button
                    type="submit"
                    className="settings-save-button"
                    disabled={!themeName.trim()}
                  >
                    <Plus size={14} aria-hidden="true" />
                    Save theme
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="settings-custom-saved">
            <div className="settings-saved-head">
              <p className="settings-eyebrow">Your presets</p>
              <h3>Saved themes</h3>
              <p>Open one to jump straight back to your custom look.</p>
            </div>

            {savedThemes.length > 0 ? (
              <div className="settings-saved-list">
                {savedThemes.map((theme) => {
                  const active = theme.id === appearance.activeThemeId;
                  return (
                    <div key={theme.id} className="settings-saved-item" data-active={active}>
                      {renamingId === theme.id ? (
                        <input
                          autoFocus
                          className="settings-rename-input"
                          aria-label={`Rename ${theme.name}`}
                          maxLength={40}
                          value={renameDraft}
                          onChange={(event) => setRenameDraft(event.currentTarget.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              event.currentTarget.blur();
                            } else if (event.key === "Escape") {
                              event.preventDefault();
                              cancelRenameRef.current = true;
                              event.currentTarget.blur();
                            }
                          }}
                          onBlur={() => finishRename(theme)}
                        />
                      ) : (
                        <button
                          type="button"
                          className="settings-saved-apply"
                          aria-pressed={active}
                          title={`Switch to ${theme.name}`}
                          onClick={() => applyCustomTheme(theme)}
                        >
                          <span
                            className="settings-saved-swatch"
                            style={
                              {
                                "--swatch-bg": theme.background,
                                "--swatch-accent": theme.accent,
                              } as CSSProperties
                            }
                            aria-hidden="true"
                          />
                          <span className="settings-saved-copy">
                            <strong>{theme.name}</strong>
                            <small>
                              {theme.background.toUpperCase()} · {theme.accent.toUpperCase()}
                            </small>
                          </span>
                          {active && <Check size={14} aria-hidden="true" />}
                        </button>
                      )}
                      <button
                        type="button"
                        className="settings-saved-rename-button"
                        title={renamingId === theme.id ? "Cancel rename" : `Rename ${theme.name}`}
                        aria-label={
                          renamingId === theme.id ? "Cancel rename" : `Rename ${theme.name}`
                        }
                        onMouseDown={(event) => {
                          // Keep the input focused so blur doesn't commit first.
                          event.preventDefault();
                        }}
                        onClick={() =>
                          renamingId === theme.id ? cancelRename() : startRename(theme)
                        }
                      >
                        {renamingId === theme.id ? (
                          <X size={14} aria-hidden="true" />
                        ) : (
                          <Pencil size={14} aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        className="settings-saved-delete"
                        title={`Delete ${theme.name}`}
                        aria-label={`Delete ${theme.name}`}
                        onClick={() => handleDeleteTheme(theme.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="settings-saved-empty">
                No saved themes yet. Pick your colours, then choose “Save as a new theme” above.
              </p>
            )}
          </div>
        </section>

        <section className="settings-card settings-system-card">
          <div className="settings-card-head">
            <p className="settings-eyebrow">On this device</p>
            <h2>Storage &amp; diagnostics</h2>
            <p>
              These deserve more room than a settings card. Each opens as its own screen: a full log
              viewer with a collapsible file list, and a clear map of where your files live.
            </p>
          </div>
          <div className="settings-system-links">
            <SystemLink
              kind="logs"
              projectId={projectId}
              icon={<ScrollText size={17} strokeWidth={1.8} />}
              title="Logs"
              description="Browse daily logs, filter errors and copy a bug report."
            />
            <SystemLink
              kind="storage"
              projectId={projectId}
              icon={<HardDrive size={17} strokeWidth={1.8} />}
              title="Storage"
              description="See what is saved globally, what lives with a project and how to back it up."
            />
          </div>
        </section>
      </div>

      <PerformanceSettings />
      <VersionSettings />
    </section>
  );
}

/** Global appearance page, reached from the root project picker or the sidebar. */
export function SettingsPage() {
  const navigate = useNavigate();
  return (
    <SettingsView
      back={
        <ToolHeaderButton onClick={() => void navigate({ to: "/" })}>
          <ArrowLeft size={13} aria-hidden="true" />
          Projects
        </ToolHeaderButton>
      }
    />
  );
}

/** Same settings, kept inside a project so the tool links stay in the layout. */
export function ProjectSettingsPage() {
  const { projectId } = useParams({ from: "/projects/$projectId/settings" });
  const navigate = useNavigate();
  const valid = isProjectId(projectId);
  return (
    <SettingsView
      projectId={valid ? projectId : undefined}
      back={
        <ToolHeaderButton
          onClick={() => {
            if (valid) void navigate({ to: "/projects/$projectId", params: { projectId } });
            else void navigate({ to: "/" });
          }}
        >
          <ArrowLeft size={13} aria-hidden="true" />
          {valid ? "Project" : "Projects"}
        </ToolHeaderButton>
      }
    />
  );
}
