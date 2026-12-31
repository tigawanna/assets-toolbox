export interface HelpControl {
  keys: string[];
  title: string;
  detail: string;
  /** CSS selector for the guided tour. Steps without one are shown centered. */
  target?: string;
  /** Shorter wording used in the tour tooltip. */
  tour?: string;
}

export interface HelpStep {
  title: string;
  detail: string;
}

export interface HelpWorkflow {
  title: string;
  summary: string;
  steps: HelpStep[];
}

export interface HelpGuide {
  slug: string;
  name: string;
  summary: string;
  whatItIs: string;
  goodFor: string[];
  notGoodFor: string[];
  features: string[];
  workflows: HelpWorkflow[];
  controls: HelpControl[];
}

export interface TourStep {
  id: string;
  title: string;
  content: string;
  target: string;
  placement?: "auto" | "center" | "top" | "bottom" | "left" | "right";
  before?: () => Promise<void>;
}

export const HELP_GUIDES: HelpGuide[] = [
  {
    slug: "compose",
    name: "Icon Compose",
    summary: "Draw and edit vector icons and marks.",
    whatItIs:
      "A small vector editor for marks, glyphs and icons. Draw shapes, add text, morph a path, then export SVG or PNG straight into the current project.",
    goodFor: [
      "Simple geometric marks and icon sets",
      "Quick variations of a logo before committing to it",
      "Editable SVG output with named layers",
      "Preparing a source mark for Brand Assets and Expo Assets",
    ],
    notGoodFor: [
      "Detailed illustrations or photo editing",
      "Complex multi-page layouts or long-form typography",
      "Pixel-perfect font rendering — text is converted to paths",
      "Animating or exporting motion graphics",
    ],
    features: [
      "Every drawing is saved as a project document, so you can reopen and tweak it.",
      "Generated files are added to the project's shared asset library.",
      "Morph corners turns a rectangle into a custom silhouette you can keep editing.",
      "Focus mode hides the panels when you just want to look at the artwork.",
      "Press ? on any screen for the full shortcut list.",
    ],
    workflows: [
      {
        title: "Draw and style a mark",
        summary: "From an empty canvas to a finished icon you can export.",
        steps: [
          {
            title: "Draw the first shape",
            detail:
              "Pick Rectangle with R and drag on the canvas. Hold Shift while dragging for a perfect square.",
          },
          {
            title: "Change its colour",
            detail:
              "Keep the shape selected and set the fill and stroke in the inspector on the right. The change applies immediately.",
          },
          {
            title: "Add the rest of the mark",
            detail:
              "Switch to Ellipse (E) or the Pen (P) and draw the remaining pieces. Each one stays a separate, editable object.",
          },
          {
            title: "Reshape with points",
            detail:
              "Press N for Node / morph, then drag the round handles to move corners and curves into the silhouette you want.",
          },
          {
            title: "Fit and export",
            detail:
              "Press ⌘0 to fit the whole drawing, then use Download PNG or Copy to take the result into another tool.",
          },
        ],
      },
      {
        title: "Group, ungroup and detach",
        summary: "Keep a multi-part mark together without losing control of its pieces.",
        steps: [
          {
            title: "Select several objects",
            detail:
              "Hold Shift and click each shape on the canvas, or drag a selection box around them.",
          },
          {
            title: "Group them",
            detail: "Press ⌘G (Ctrl G on Windows). The shapes now move and resize as one object.",
          },
          {
            title: "Ungroup when you need a part",
            detail: "Press ⌘⇧G. The objects split apart again and their transforms are preserved.",
          },
          {
            title: "Detach one nested object",
            detail:
              "Use Detach to pull a single object out of a group without flattening the rest of it.",
          },
        ],
      },
      {
        title: "Clean up a dropped-in SVG",
        summary: "Take artwork from elsewhere and make it editable here.",
        steps: [
          {
            title: "Bring the SVG in",
            detail:
              "Add the SVG to the project library, then open it in Icon Compose. It arrives as editable objects.",
          },
          {
            title: "Replace stray paths with lines",
            detail: "Use the Line tool (L) to draw over broken edges, then delete the old path.",
          },
          {
            title: "Reposition with the dot handles",
            detail:
              "Switch to Node / morph and drag the dot handles to move individual points until the shape sits right.",
          },
          {
            title: "Convert a shape to a path",
            detail: "Object to Path (⌘⇧C) lets you morph a plain shape as freely as a drawn path.",
          },
          {
            title: "Export the cleaned version",
            detail:
              "Download the result — generated files are committed back to the project asset library.",
          },
        ],
      },
    ],
    controls: [
      {
        keys: ["V"],
        title: "Select",
        detail:
          "Pick, move and resize objects. Click an object to select it; drag a corner to resize.",
        target: 'button[aria-label="Select"]',
        tour: "Select is your default tool. Click a shape to select it, drag to move, drag a handle to resize.",
      },
      {
        keys: ["R"],
        title: "Rectangle",
        detail: "Drag on the canvas to draw a rectangle. Hold Shift while dragging for a square.",
        target: 'button[aria-label="Rectangle"]',
      },
      {
        keys: ["E"],
        title: "Ellipse",
        detail: "Drag to draw a circle or ellipse. Hold Shift for a perfect circle.",
        target: 'button[aria-label="Ellipse"]',
      },
      {
        keys: ["L"],
        title: "Line",
        detail: "Draw a straight line between two points. Endpoints stay draggable afterwards.",
        target: 'button[aria-label="Line"]',
      },
      {
        keys: ["P"],
        title: "Pen",
        detail: "Click to place points, then click the first point again to close the path.",
        target: 'button[aria-label="Pen"]',
      },
      {
        keys: ["T"],
        title: "Text",
        detail: "Add a text object. Type in the inspector to change the content and size.",
        target: 'button[aria-label="Text"]',
      },
      {
        keys: ["N"],
        title: "Node / morph",
        detail: "Switch to editing individual points of a path so you can reshape any object.",
        target: 'button[aria-label="Node / morph"]',
      },
      {
        keys: ["K"],
        title: "Morph corners",
        detail: "Round or cut the corners of the selected shape. Great for app-icon silhouettes.",
        target: 'button[aria-label="Morph corners"]',
      },
      {
        keys: ["⌘Z", "Ctrl Z"],
        title: "Undo / Redo",
        detail:
          "Step backwards through edits or bring them back. The toolbars have matching buttons.",
        target: 'button[aria-label="Undo"]',
        tour: "Made a mistake? Undo steps back through your edits, Redo brings them back.",
      },
      {
        keys: ["⌘0"],
        title: "Fit view",
        detail: "Zoom and center the whole drawing in the canvas.",
        target: 'button[aria-label="Fit view"]',
      },
      {
        keys: ["C"],
        title: "Recenter",
        detail: "Center the canvas on the current selection without changing zoom.",
        target: 'button[aria-label="Recenter"]',
      },
      {
        keys: ["\\"],
        title: "Focus mode",
        detail:
          "Hide the side panels so only the artwork and canvas remain. Press again to restore.",
        target: 'button[aria-label="Focus mode"]',
      },
      {
        keys: ["⇧?"],
        title: "Keyboard shortcuts",
        detail: "Open the full shortcut reference for this screen. Escape closes it.",
        target: 'button[aria-label="Keyboard shortcuts"]',
        tour: "Stuck? Press Shift+? anywhere to see every shortcut available on this screen.",
      },
      {
        keys: ["⌘D"],
        title: "Duplicate",
        detail: "Copy the selection in place, slightly offset from the original.",
        target: 'button[title^="Copy the selection"]',
      },
      {
        keys: ["Del"],
        title: "Delete",
        detail: "Remove the selection. Undo brings it straight back.",
        target: 'button[title^="Remove the selected objects"]',
      },
    ],
  },
  {
    slug: "inspect",
    name: "Social Inspect",
    summary: "See how a URL looks when shared.",
    whatItIs:
      "Paste a URL and get a report of the exact Open Graph tags, Twitter card fields, favicon and preview images that social apps and chat clients use when someone shares it.",
    goodFor: [
      "Checking a share card before you ship a page",
      "Finding a missing or wrong og:image",
      "Comparing how the same URL renders across previews",
      "Grabbing a favicon or social image for reuse in the project",
    ],
    notGoodFor: [
      "Full SEO audits or ranking advice",
      "Sites behind a login or paywall",
      "Screenshotting layouts — use Screenshot Studio for that",
      "Pages that need JavaScript to render their meta tags",
    ],
    features: [
      "The URL is saved in the project document, so reopening the tool restores it.",
      "Tabs separate the raw tag list from the rendered previews.",
      "Example URLs are one click away when you have nothing to paste.",
      "Found images can be added to the project's shared asset library.",
    ],
    workflows: [
      {
        title: "Check a share card before you publish",
        summary: "See exactly what people will see when the link is pasted into an app.",
        steps: [
          {
            title: "Paste the address",
            detail:
              "Press / to jump into the URL field, paste the address and press Enter (or click Inspect).",
          },
          {
            title: "Look at the rendered previews",
            detail:
              "Open the preview tabs to see the card as Slack, X, iMessage and search results would show it.",
          },
          {
            title: "Verify the raw fields",
            detail:
              "Switch to the tag view and check og:title, og:description and og:image. This is where a missing image shows up first.",
          },
          {
            title: "Fix the source and re-run",
            detail:
              "Change the meta tags on the actual page, then inspect the same URL again. Cached previews can take a moment to refresh.",
          },
          {
            title: "Reuse anything useful",
            detail:
              "Click a found image to preview it larger and add it to this project's shared asset library.",
          },
        ],
      },
      {
        title: "Try a known-good example",
        summary: "Learn the report layout without needing a URL of your own.",
        steps: [
          {
            title: "Pick an example",
            detail:
              "Click one of the sample addresses under the input — a live site, GitHub, or a localhost address.",
          },
          {
            title: "Read the status line",
            detail:
              "The report shows which checks passed and failed, so you can see what a healthy result looks like.",
          },
          {
            title: "Compare with your own URL",
            detail:
              "Inspect your page next and use the example as the reference for what should be present.",
          },
        ],
      },
    ],
    controls: [
      {
        keys: ["/"],
        title: "Focus URL field",
        detail: "Jump straight to the address input without touching the mouse.",
        target: 'input[aria-label="URL to inspect"]',
        tour: "Press / to focus the URL field, then paste any address you want to check.",
      },
      {
        keys: ["Enter"],
        title: "Inspect",
        detail: "Run the inspection on the address currently in the field.",
        target: 'button[data-tour="inspect-button"]',
        tour: "Hit Inspect (or Enter) to fetch and parse the page's share metadata.",
      },
      {
        keys: ["Click"],
        title: "Example URLs",
        detail: "Try a ready-made address to see the report format instantly.",
        target: 'button[data-tour="sample-url"]',
        tour: "No URL handy? These examples run an inspection with one click.",
      },
      {
        keys: ["Tab"],
        title: "Preview tabs",
        detail: "Switch between the rendered social cards and the underlying field values.",
        target: '.inspect-tabs [role="tab"]',
        tour: "Tabs let you move between the visual preview and the raw metadata.",
      },
      {
        keys: ["Click"],
        title: "Open a found image",
        detail: "Click an image in the report to preview it larger or save it to the project.",
        target: ".inspect-report img",
        tour: "Images found on the page can be previewed and reused in this project.",
      },
      {
        keys: ["Click"],
        title: "Change the address",
        detail: "The tool header's Inspect URL button returns focus to the input at any time.",
        target: 'button[aria-label="Inspect URL"]',
      },
      {
        keys: ["Esc"],
        title: "Close overlays",
        detail: "Escape dismisses dialogs and the shortcut list without losing your report.",
      },
      {
        keys: ["⇧?"],
        title: "Keyboard shortcuts",
        detail: "Open the shortcut reference for the current screen.",
      },
      {
        keys: ["Ctrl B"],
        title: "Toggle sidebar",
        detail: "Collapse the navigation to give the report more room.",
      },
      {
        keys: ["Back"],
        title: "Return to the project",
        detail:
          "Use the project switcher in the sidebar to move to another project or back to the dashboard.",
      },
    ],
  },
  {
    slug: "brand",
    name: "Brand Assets",
    summary: "Generate a brand kit from one source mark.",
    whatItIs:
      "Give it a logo and it produces a consistent set of brand files: favicons, an app icon, a social sharing card and a web manifest, all derived from the same artwork and colors.",
    goodFor: [
      "Turning one logo into a coherent favicon and icon set",
      "Building an Open Graph card that matches your brand — generate one automatically or design your own in OG Images.",
      "Keeping a project's brand files in one place",
      "Handing a repeatable recipe to an MCP agent",
    ],
    notGoodFor: [
      "Designing a logo from scratch — bring a source mark or draw one in Icon Compose.",
      "Full brand guidelines documents",
      "Photographic or highly textured artwork",
      "Legal trademark checks",
    ],
    features: [
      "The source artwork stays in the project and can be swapped without redoing the form.",
      "Outputs are editable tool documents — reopen the tool to change colors and regenerate.",
      "The social card has its own page, OG Images, and the design you make there is used here.",
      "Custom social-card designs are stored as project assets and reused on regeneration.",
      "The same generation is available to agents through MCP.",
    ],
    workflows: [
      {
        title: "Build a complete kit from one logo",
        summary: "One source mark becomes every file a web app usually needs.",
        steps: [
          {
            title: "Choose the source mark",
            detail:
              "Click Choose and pick a transparent SVG or PNG from your files. It is stored in this project so other tools can use it.",
          },
          {
            title: "Set the brand colours",
            detail:
              "Fill the plate, theme and background colours. Use the pickers or type hex values — the preview updates as you go.",
          },
          {
            title: "Fine-tune the social card",
            detail:
              "Click Open visual editor to go to OG Images. Drag layers into place or try a template; the card is saved back to Brand Assets by itself.",
          },
          {
            title: "Generate the set",
            detail:
              "Click Generate. Favicons, the app icon, the social card and the web manifest are written into the project asset library.",
          },
          {
            title: "Check the outputs",
            detail:
              "Click any generated preview to open it in the zoomable gallery, then use Copy config to take the manifest into your app.",
          },
        ],
      },
      {
        title: "Reuse a design in another project",
        summary: "Keep a card look you like without rebuilding it.",
        steps: [
          {
            title: "Save the design",
            detail:
              "In OG Images, choose Save as template and give it a name. It is saved in the app's global template file, shared by every project and visible to AI agents.",
          },
          {
            title: "Switch projects",
            detail: "Use the project switcher in the sidebar and open OG Images there.",
          },
          {
            title: "Apply the template",
            detail:
              "Open the template gallery in the editor and apply the saved design. Your new project's mark and colours fill it in.",
          },
        ],
      },
    ],
    controls: [
      {
        keys: ["Click"],
        title: "Choose source artwork",
        detail:
          "Pick the logo or mark this kit is built from. It is stored in the project for other tools.",
        target: 'button[data-tour="choose-source"]',
        tour: "Start here — choose the source logo. Everything else is derived from it.",
      },
      {
        keys: ["Click"],
        title: "Generate",
        detail:
          "Run the generator with the current form values. Results are added to the project library.",
        target: 'button[data-tour="generate"]',
        tour: "Generate writes the finished files into this project's shared asset library.",
      },
      {
        keys: ["Click"],
        title: "Reset",
        detail: "Put every field back to its default values without deleting generated files.",
        target: 'button[title="Reset all fields to defaults"]',
      },
      {
        keys: ["Click"],
        title: "Open visual editor",
        detail:
          "Open the OG Images page to design the social card: move layers, change colors and apply templates.",
        target: 'button[data-tour="open-og-editor"]',
        tour: "This opens OG Images, where you design the social card. It is saved back here by itself.",
      },
      {
        keys: ["Click"],
        title: "Customize social card",
        detail: "Open the card editor directly from its preview.",
        target: 'button[aria-label="Customize social card"]',
      },
      {
        keys: ["Click"],
        title: "Plate color",
        detail: "Set the background plate behind your mark. Use the picker or type a hex value.",
        target: 'input[aria-label="Plate color hex value"]',
      },
      {
        keys: ["Click"],
        title: "Theme color",
        detail: "The accent used across the generated card and previews.",
        target: 'input[aria-label="Theme hex value"]',
      },
      {
        keys: ["Click"],
        title: "Background color",
        detail: "The card's main background, independent of the plate.",
        target: 'input[aria-label="Background hex value"]',
      },
      {
        keys: ["Select"],
        title: "Card layout",
        detail: "Choose between standalone, fullscreen, minimal UI and browser preview layouts.",
        target: 'select[data-tour="card-layout"]',
      },
      {
        keys: ["Click"],
        title: "Save as template",
        detail: "In the visual editor, save your card design globally so any project can apply it.",
        tour: "Designs you like can be saved as templates and reused in other projects.",
      },
      {
        keys: ["Click"],
        title: "Copy prompt or config",
        detail: "Copy the exact prompt or generated config for use elsewhere or with an agent.",
      },
      {
        keys: ["⇧?"],
        title: "Keyboard shortcuts",
        detail: "Open the shortcut reference for the current screen.",
      },
    ],
  },
  {
    slug: "og",
    name: "OG Images",
    summary: "Design the card people see when your link is shared.",
    whatItIs:
      "A layer editor for Open Graph images, the pictures that social apps and chats show next to a link. Start from a template or a blank card; the finished PNG is saved to Brand Assets by itself.",
    goodFor: [
      "One strong card for a site, app or repository",
      "Letting an agent design a card while you watch and adjust",
      "Keeping a card style as a template for other projects",
    ],
    notGoodFor: [
      "A different card for every page of a site — generate those in your site's build",
      "Store screenshots — use Screenshot Studio or Web Store Shots",
    ],
    features: [
      "Every template adapts to the length of your title and leaves a place for your mark.",
      "Changes save as you go, and Brand Assets uses the latest card.",
      "An agent's edits appear live and can be undone like your own.",
    ],
    workflows: [
      {
        title: "Design a card",
        summary: "From a template to a finished og.png.",
        steps: [
          {
            title: "Fill in the card details",
            detail: "Add a title, description and site label in the panel on the right.",
          },
          {
            title: "Pick a template",
            detail: "Click Templates and choose a layout. It uses your text and your brand mark.",
          },
          {
            title: "Adjust the layers",
            detail:
              "Drag a layer to move it, drag its corners to resize it, and change its colours in the panel.",
          },
          {
            title: "Use the card",
            detail:
              "Click Export PNG for the file alone, or generate the set in Brand Assets to get it with the icons and tags.",
          },
        ],
      },
    ],
    controls: [
      {
        keys: ["Click"],
        title: "Templates",
        detail: "Choose a ready-made layout, or one you saved from another project.",
        target: 'button[aria-label="Choose a template"]',
        tour: "Start from a template. It fills in your title, your text and your brand mark.",
      },
      {
        keys: ["Click"],
        title: "Add a layer",
        detail: "Add text, rectangles, ellipses and images, then drag them into place.",
        target: 'button[aria-label="Add rectangle"]',
        tour: "Add shapes, text and images here, then drag them around on the card.",
      },
      {
        keys: ["Click"],
        title: "Export PNG",
        detail: "Save the card as og.png in the project's exports.",
        target: 'button[aria-label="Export PNG"]',
        tour: "The card is saved to Brand Assets as you work. Export gives you the PNG by itself.",
      },
    ],
  },
  {
    slug: "expo",
    name: "Expo Assets",
    summary: "Produce the icons a mobile app needs.",
    whatItIs:
      "Generate the full set of Expo app icons and splash screens from one mark: iOS and Android icons, adaptive icons, notification icons and a splash background, plus the matching app.json config.",
    goodFor: [
      "Creating every required icon size from one source image",
      "Keeping Android adaptive icons consistent with iOS icons",
      "Getting an app.json snippet you can paste into a project",
      "Regenerating assets after a brand color change",
    ],
    notGoodFor: [
      "Building the app itself or editing native projects",
      "Designing a new logo — supply a finished mark",
      "Store listing screenshots — use Screenshot Studio",
      "App Store review or submission",
    ],
    features: [
      "Source artwork is shared with Brand Assets, so you only upload a logo once.",
      "Optional logos can be left empty and generated from the primary mark.",
      "Previews update as you change colors and sizes.",
      "Generated files and the form values are stored as a project document.",
      "Agents can call the same generator through MCP.",
    ],
    workflows: [
      {
        title: "Generate a mobile icon set",
        summary: "From one logo to every size an Expo app asks for.",
        steps: [
          {
            title: "Pick the primary logo",
            detail:
              "Click Change next to the primary artwork. If Brand Assets already has a mark in this project, choose it instead of uploading again.",
          },
          {
            title: "Fill optional variants if needed",
            detail:
              "The dark and tinted splash logos can be left empty — the generator falls back to the primary mark.",
          },
          {
            title: "Set brand and splash colours",
            detail:
              "Choose the icon tint and the background that sits behind the splash logo on both platforms.",
          },
          {
            title: "Generate the assets",
            detail:
              "Click Generate. iOS icons, Android adaptive icons, the 512 × 512 Google Play icon, notification icons and splash screens are added to the project library.",
          },
          {
            title: "Inspect and copy config",
            detail:
              "Click a preview to zoom into its edges, then copy the generated app.json config into your Expo project.",
          },
        ],
      },
      {
        title: "Update icons after a rebrand",
        summary: "Change the inputs once and regenerate everything together.",
        steps: [
          {
            title: "Reopen this tool",
            detail:
              "The form keeps your previous values as an editable project document — nothing is locked in.",
          },
          {
            title: "Swap the mark or colours",
            detail:
              "Change the source artwork or the brand colour. Previews update before you generate.",
          },
          {
            title: "Generate again",
            detail:
              "New files are written to the library; old ones are still there if you need to compare them.",
          },
        ],
      },
    ],
    controls: [
      {
        keys: ["Click"],
        title: "Change source artwork",
        detail: "Swap the primary logo used for every generated icon.",
        target: 'button[data-tour="change-source"]',
        tour: "Pick the primary logo here. All icon sizes are derived from it.",
      },
      {
        keys: ["Click"],
        title: "Generate",
        detail: "Create the icon set and splash screens and add them to the project library.",
        target: 'button[data-tour="generate"]',
        tour: "Generate writes the finished icons and splash screens into this project.",
      },
      {
        keys: ["Click"],
        title: "Reset",
        detail: "Restore the form to its defaults without deleting anything already generated.",
        target: 'button[title="Reset all fields to defaults"]',
      },
      {
        keys: ["Click"],
        title: "Optional logos",
        detail: "Reveal fields for alternate icons. Leaving them empty reuses the primary mark.",
        target: 'button[data-tour="optional-logos"]',
      },
      {
        keys: ["Click"],
        title: "Brand color",
        detail:
          "The main tint used for adaptive and notification icons. Pick visually or enter hex.",
        target: 'input[aria-label="Brand color hex value"]',
      },
      {
        keys: ["Click"],
        title: "Splash background",
        detail: "Background color behind the splash logo on Android and iOS.",
        target: 'input[aria-label="Splash background hex value"]',
      },
      {
        keys: ["Click"],
        title: "Preview a size",
        detail: "Click any generated preview to open it in the zoomable gallery.",
        target: ".expo-preview-card",
        tour: "Previews open in a gallery where you can zoom at the cursor and pan around.",
      },
      {
        keys: ["Click"],
        title: "Copy app.json config",
        detail: "Copy the generated configuration straight into your Expo project.",
      },
      {
        keys: ["Click"],
        title: "Copy prompt",
        detail: "Copy a text prompt that reproduces these settings with an agent.",
      },
      {
        keys: ["⇧?"],
        title: "Keyboard shortcuts",
        detail: "Open the shortcut reference for this screen.",
      },
      {
        keys: ["Ctrl B"],
        title: "Toggle sidebar",
        detail: "Collapse the navigation for more canvas room.",
      },
    ],
  },
  {
    slug: "studio",
    name: "Screenshot Studio",
    summary: "Compose store-ready screenshot boards.",
    whatItIs:
      "A canvas for building the long screenshot strips app stores want. Drop in device frames, add headlines and shapes, then export each scene as a PNG in the sizes the stores expect.",
    goodFor: [
      "App Store and Google Play screenshot strips",
      "Showing one flow across several device sizes",
      "Reusing a board layout for a future release",
      "Quick annotated mockups from imported screenshots",
    ],
    notGoodFor: [
      "Recording video or animated previews",
      "Highly detailed illustration work",
      "Writing marketing copy — bring your own text",
      "Editing the screenshots themselves; edit the source image first",
    ],
    features: [
      "Boards and their layers are saved per project and persist between sessions.",
      "Whole boards can be saved as global templates and applied in any project.",
      "Add strips has the exact sizes Google Play and the App Store take, from phone to desktop, and how many images each one allows.",
      "The asset drawer previews images with zoom and arrow-key navigation.",
      "Scroll moves the board up and down, Shift + scroll moves it sideways, and Ctrl + scroll zooms at the pointer.",
      "Store rules can be applied to keep slices within platform requirements.",
    ],
    workflows: [
      {
        title: "Build one store-ready strip",
        summary:
          "A device frame on the board is the final output: its bounds are the image the store will show.",
        steps: [
          {
            title: "Add strips for your store",
            detail:
              "Click Add strips, open Google Play or App Store, tick the sizes you need and press Enter. Each strip is already cut into slices of the exact size the store asks for.",
          },
          {
            title: "Add the scenes you need",
            detail:
              "Use + to add a slice for each step of your story, up to what the store takes. Each slice exports as its own image.",
          },
          {
            title: "Place your screenshots",
            detail:
              "Open Assets, import a screenshot, then click it to place it on the board or onto a selected device.",
          },
          {
            title: "Add and tilt devices",
            detail:
              "Drop in more device frames, rotate them and arrange several across a single strip. Foldables, desktops and browser windows are all available.",
          },
          {
            title: "Label the story",
            detail:
              "Add a headline, subtext, lines and shapes from the element menu to explain what each scene is showing.",
          },
          {
            title: "Export and read the guides",
            detail:
              "Click Export board. The dotted lines on the canvas mark exactly where each portrait image lands in the exported file.",
          },
        ],
      },
      {
        title: "Make a different board per platform",
        summary: "iOS and Android often need different device mixes and different moods.",
        steps: [
          {
            title: "Save the board you like",
            detail:
              "Use Save board as template in the header and name it. The whole layout is stored in the app's global template file, ready in any project.",
          },
          {
            title: "Create a second board",
            detail: "Start another board for iOS with its own device set and copy style.",
          },
          {
            title: "Build an Android / large-screen board",
            detail:
              "Use Clone for tablet or Clone for Chromebook to copy a phone strip into the size Google Play asks for. Then replace the phone screenshots with ones from that device.",
          },
          {
            title: "Reuse the layout elsewhere",
            detail:
              "Open Browse board templates in any project and apply your saved template to start from the same composition.",
          },
        ],
      },
      {
        title: "Keep the canvas under control",
        summary: "Small habits that make composing a strip much faster.",
        steps: [
          {
            title: "Fit everything with 0",
            detail: "Press 0 or click Recenter board to see every strip at once after zooming in.",
          },
          {
            title: "Zoom toward what matters",
            detail:
              "Hold Ctrl and scroll, or pinch on a trackpad, to zoom at the pointer. Scroll to move up and down, and hold Shift to move sideways.",
          },
          {
            title: "Undo freely",
            detail: "Ctrl Z steps back through changes; the History panel shows the full sequence.",
          },
          {
            title: "Check the slice count before exporting",
            detail:
              "A strip with too few or too many images for its store says so next to the slice count. Use App Store or Google Play under Store rules to switch a strip to the other store.",
          },
        ],
      },
    ],
    controls: [
      {
        keys: ["Click"],
        title: "Board name",
        detail: "Rename the board. The name follows the exported files.",
        target: 'input[aria-label="Board name"]',
      },
      {
        keys: ["Click"],
        title: "Scene strip name",
        detail: "Name the current strip so exports are easy to identify.",
        target: 'input[data-testid="header-strip-name"]',
      },
      {
        keys: ["0"],
        title: "Recenter board",
        detail: "Fit every scene strip into the current view.",
        target: 'button[data-testid="recenter-board"]',
        tour: "Press 0 or use Recenter to fit the whole board back into view.",
      },
      {
        keys: ["Click"],
        title: "Add strips",
        detail:
          "Add an empty strip for each store size you tick, in the exact pixels the store takes.",
        target: 'button[data-testid="add-strips"]',
        tour: "Open a store, tick the sizes you need, and get a ready-cut strip for each.",
      },
      {
        keys: ["Click"],
        title: "Strip size",
        detail: "See or change the store size of the selected strip.",
        target: 'button[data-testid="strip-size"]',
      },
      {
        keys: ["+ / −"],
        title: "Add or remove slices",
        detail: "Change how many images this strip has, up to what the store takes.",
        target: 'button[title="Remove the last slice"]',
      },
      {
        keys: ["Click"],
        title: "Assets",
        detail: "Open the asset drawer to import images and place them on the board or a slice.",
        target: 'button[aria-label="Open assets"]',
        tour: "Import screenshots here, then click one to place it on a slice or a device.",
      },
      {
        keys: ["["],
        title: "Toggle library",
        detail: "Hide or show the left-hand library panel.",
        target: 'button[aria-label="Hide library ([)"]',
      },
      {
        keys: ["]"],
        title: "Toggle inspector",
        detail: "Hide or show the properties panel on the right.",
        target: 'button[aria-label="Hide inspector (])"]',
      },
      {
        keys: ["Ctrl Z"],
        title: "Undo",
        detail: "Step back through board changes. History is also available as a panel.",
        target: 'button[aria-label="Undo last change"]',
      },
      {
        keys: ["Click"],
        title: "Save board as template",
        detail: "Name and save the whole board globally so any project can reuse it.",
        target: 'button[aria-label="Save board as template"]',
        tour: "Like this layout? Save the whole board as a template for future projects.",
      },
      {
        keys: ["Click"],
        title: "Browse templates",
        detail: "Open the template library to apply or delete saved boards.",
        target: 'button[aria-label="Browse board templates"]',
      },
      {
        keys: ["Click"],
        title: "Export board",
        detail: "Download every slice in the board as a set of PNGs.",
        target: 'button[data-testid="export-board"]',
        tour: "Export produces one PNG per scene, ready for the store listing.",
      },
      {
        keys: ["Scroll", "Shift", "Ctrl"],
        title: "Zoom and pan",
        detail:
          "Scroll to move up and down, Shift + scroll to move sideways, and Ctrl + scroll or pinch to zoom.",
        target: '[data-testid="recenter-canvas"]',
        tour: "Scroll to move the board, hold Shift to go sideways, and hold Ctrl to zoom where your cursor is.",
      },
    ],
  },
  {
    slug: "web-store",
    name: "Web Store Shots",
    summary: "Crop and compose Chrome Web Store images.",
    whatItIs:
      "A focused workspace for the Chrome Web Store listing images: 1280 × 800 or 640 × 400 screenshots, a 440 × 280 small promo tile and a 1400 × 560 marquee tile. Crop an existing capture, or compose a new image with a browser window, headline and brand colours.",
    goodFor: [
      "Turning an ordinary app screenshot into a clean listing image",
      "Making a five-image Chrome Web Store screenshot set",
      "Producing the small and marquee promo tiles",
      "Kept-on-brand copy and colours across every scene",
    ],
    notGoodFor: [
      "Long App Store or Play Store device strips — use Screenshot Studio",
      "Recording video or animated previews",
      "Editing the screenshot's UI itself",
      "Fine-grained drawing or illustration",
    ],
    features: [
      "Every export is rendered at the exact upload size rather than resized afterwards.",
      "Screenshots can contain up to five scenes; Save set writes each one as its own PNG.",
      "Crop mode fills the frame at 100%, so there are no letterbox bars.",
      "The browser frame uses your website as its address label.",
      "Compose mode is directly manipulable: drag the headline, brand, supporting line or browser window on the preview.",
      "Imported images are added to the project library and can be reused in any scene.",
    ],
    workflows: [
      {
        title: "Crop an existing screenshot",
        summary: "Get a capture to the listing ratio without distorting it.",
        steps: [
          {
            title: "Pick the listing size",
            detail:
              "Choose 1280 × 800 for the recommended screenshot size, or the smaller accepted 640 × 400.",
          },
          {
            title: "Import the capture",
            detail:
              "Choose a screenshot with the system file dialog. It is copied into this project.",
          },
          {
            title: "Pan and zoom",
            detail:
              "Drag the preview to choose the visible part, then raise zoom to crop tighter. Centre and fit restores the full cover.",
          },
          {
            title: "Save the PNG",
            detail:
              "Save PNG writes an exact-size image into the project and lists it in the project assets.",
          },
        ],
      },
      {
        title: "Build a listing set from scratch",
        summary: "A browser window, copy and colour — repeated across up to five scenes.",
        steps: [
          {
            title: "Switch to Build from scratch",
            detail:
              "The compose mode starts with one scene. Add scenes for each feature you want to show.",
          },
          {
            title: "Choose a screenshot and brand",
            detail:
              "Import the app capture for the active scene, set the brand name, website and optional logo image.",
          },
          {
            title: "Write the story",
            detail:
              "Give each scene a headline and supporting line. The renderer picks a readable size and wraps the copy automatically.",
          },
          {
            title: "Set the mood",
            detail:
              "Use background, gradient, accent and text colours. Turn the browser frame off for a clean capture.",
          },
          {
            title: "Move things around",
            detail:
              "Click the headline, brand, supporting line or browser window on the preview and drag it into place - or nudge it with the arrow keys. Each scene keeps its own positions, and they scale with every listing size. Reset positions restores the automatic layout.",
          },
          {
            title: "Export one or all",
            detail:
              "Save PNG exports the active scene; Save set saves every scene as its own PNG at the chosen listing size.",
          },
        ],
      },
      {
        title: "Make the promo tiles",
        summary: "The two Chrome Web Store promo images reuse the same copy and colours.",
        steps: [
          {
            title: "Pick a promo size",
            detail:
              "Small promo tile is 440 × 280; Marquee promo tile is the wide 1400 × 560 banner.",
          },
          {
            title: "Compose the tile",
            detail:
              "The layout changes to suit the ratio, keeping the logo, headline and a compact browser window.",
          },
          {
            title: "Export it",
            detail:
              "Save PNG writes the exact promo-tile size. Switch sizes to make the other one from the same scene.",
          },
        ],
      },
    ],
    controls: [
      {
        keys: ["Click"],
        title: "Editing mode",
        detail: "Switch between cropping an existing image and composing a new one.",
        target: '[data-tour="web-store-mode"]',
        tour: "Crop a capture, or switch here to build a listing image from scratch.",
      },
      {
        keys: ["Click"],
        title: "Listing size",
        detail: "Pick a screenshot or promo tile size. Every size has its own exact output ratio.",
        target: '[data-tour="web-store-size"]',
        tour: "These are the Chrome Web Store sizes. Pick one before you export.",
      },
      {
        keys: ["Click"],
        title: "Source image",
        detail: "Import the screenshot that crop mode will fit into the listing frame.",
        target: '[data-tour="web-store-source"]',
        tour: "Choose the screenshot to crop. It is copied into this project.",
      },
      {
        keys: ["Drag"],
        title: "Reposition the crop",
        detail: "Drag the preview to move the visible area. The zoom slider tightens the frame.",
        target: '[data-tour="web-store-preview"]',
        tour: "Drag the preview to choose which part of the screenshot stays visible.",
      },
      {
        keys: ["Click"],
        title: "Scenes",
        detail: "Add up to five listing screenshots and switch between them while editing.",
        target: '[data-tour="web-store-scenes"]',
        tour: "Each scene becomes its own listing screenshot. Five is the store limit.",
      },
      {
        keys: ["Click"],
        title: "Headline and supporting line",
        detail: "The copy for the active scene. The canvas wraps it inside the safe area.",
        target: '[data-tour="web-store-copy"]',
        tour: "Write one promise per scene — the renderer handles the wrapping.",
      },
      {
        keys: ["Click"],
        title: "Save PNG",
        detail: "Export the active scene at the selected size.",
        target: '[data-tour="web-store-export"]',
        tour: "Save PNG exports the current scene at the exact size the store expects.",
      },
    ],
  },
  {
    slug: "sound",
    name: "Cabra Sound",
    summary: "Find and export UI sounds.",
    whatItIs:
      "A searchable library of short interface sounds — clicks, taps, transitions and notifications. Preview anything instantly, favorite the ones you like and download them as WAV files.",
    goodFor: [
      "Finding a click, tap or transition quickly",
      "Building a shortlist of sounds for a project",
      "Exporting ready-to-use WAV files",
      "Mixing a few sounds into a single file",
    ],
    notGoodFor: [
      "Composing music or long-form audio",
      "Editing waveform details — use a DAW",
      "Voice recording or speech synthesis",
      "Mastering for distribution",
    ],
    features: [
      "Favorites float to the top and are stored per project.",
      "The search box filters by sound name as you type.",
      "Mix combines selected sounds into one WAV.",
      "WAVs saves every sound in the list as its own file in the project folder.",
      "Press / from anywhere in the tool to start searching.",
    ],
    workflows: [
      {
        title: "Find the right sound",
        summary: "From a vague idea to a file you can drop into a project.",
        steps: [
          {
            title: "Focus the search",
            detail:
              "Press / anywhere in the tool, then type what you are looking for — a name like 'click' or a quality like 'soft'.",
          },
          {
            title: "Preview candidates",
            detail:
              "Click a result to hear it immediately. Keep trying until one fits the rhythm of your interface.",
          },
          {
            title: "Star the keepers",
            detail:
              "Click the star on a sound. Favorites rise to the top of the list and are saved for this project.",
          },
          {
            title: "Export one or mix several",
            detail:
              "Download a single sound as WAV, or select a few and choose Mix to combine them into one file.",
          },
          {
            title: "Save the whole list",
            detail:
              "Use WAVs to save every sound in the list as its own file in the project folder. Search first to narrow the list.",
          },
        ],
      },
      {
        title: "Build a shortlist for a project",
        summary: "Keep a consistent set of interface sounds together.",
        steps: [
          {
            title: "Search by purpose",
            detail:
              "Work through the sounds you need — a tap, a success chime, a transition — and preview each one.",
          },
          {
            title: "Star as you go",
            detail:
              "Every starred sound floats upward, so your shortlist stays at the top even after new searches.",
          },
          {
            title: "Export the set",
            detail:
              "Choose WAVs to export each starred sound, or Mix to render them as one combined file.",
          },
        ],
      },
    ],
    controls: [
      {
        keys: ["/"],
        title: "Search sounds",
        detail: "Focus the search field and type to filter the library by name.",
        target: 'input[placeholder^="Search"]',
        tour: "Press / then type to filter the library without touching the mouse.",
      },
      {
        keys: ["Click"],
        title: "Play a sound",
        detail: "Click a sound row to hear it immediately.",
        target: 'button[data-tour="sound-pad"]',
        tour: "Click any sound to preview it right away.",
      },
      {
        keys: ["Click"],
        title: "Favorite",
        detail: "Star a sound so it rises to the top of the list for this project.",
        target: 'button[aria-label^="Favorite "]',
        tour: "Star the sounds you like — favorites float to the top and stay with this project.",
      },
      {
        keys: ["Click"],
        title: "Download as WAV",
        detail: "Export a single sound as a WAV file.",
        target: 'button[aria-label^="Download "]',
      },
      {
        keys: ["Click"],
        title: "Mute",
        detail: "Silence previews without leaving the tool.",
        target: 'button[aria-label="Mute sounds"]',
      },
      {
        keys: ["Click"],
        title: "Mix",
        detail: "Combine selected sounds into a single WAV.",
        target: 'button[data-tour="mix-tab"]',
      },
      {
        keys: ["Click"],
        title: "WAVs",
        detail: "Save every sound in the list as its own WAV file.",
        target: 'button[data-tour="wavs-tab"]',
      },
      {
        keys: ["Click"],
        title: "Random",
        detail: "Play a surprise sound from the library — handy for finding something new.",
        target: 'button[data-tour="random-tab"]',
      },
      {
        keys: ["Esc"],
        title: "Clear the search",
        detail: "Escape clears the current filter and restores the full list.",
      },
      {
        keys: ["⇧?"],
        title: "Keyboard shortcuts",
        detail: "Open the shortcut reference for this screen.",
      },
    ],
  },
];

/**
 * A curated first-run journey for Icon Compose. The generic per-control tour
 * tries to cover everything; this one follows a single job from a rectangle to
 * one exported SVG so a new user can actually follow along.
 */
export const COMPOSE_TOUR_STEPS: TourStep[] = [
  {
    id: "compose-select",
    title: "Start with Select",
    content: "Select is the default tool. Click a shape to pick it, then drag to move it.",
    target: 'button[aria-label="Select"]',
    placement: "right",
  },
  {
    id: "compose-rectangle",
    title: "Pick the rectangle",
    content:
      "Choose Rectangle (press R). You are going to draw the first piece of your mark with it.",
    target: 'button[aria-label="Rectangle"]',
    placement: "right",
  },
  {
    id: "compose-draw",
    title: "Draw the shape",
    content:
      "Drag on the canvas to draw your rectangle. Hold Shift while dragging for a perfect square.",
    target: ".canvas-area",
    placement: "bottom",
  },
  {
    id: "compose-layers",
    title: "Meet the layer list",
    content:
      "Every shape you draw becomes a layer here. Click a layer to select it, even when another shape sits on top of it.",
    target: ".layers",
    placement: "left",
  },
  {
    id: "compose-layer-actions",
    title: "Work with a layer",
    content:
      "A layer has its own controls: delete it, move it up or down the stack, or hide it while you work on something else.",
    target: ".layers",
    placement: "left",
  },
  {
    id: "compose-colors",
    title: "Change the colours",
    content:
      "With the shape selected, use Appearance to change its fill or stroke. Pick a swatch, or open the custom colour field to type a value.",
    target: ".inspector",
    placement: "left",
  },
  {
    id: "compose-group-intro",
    title: "Group is down here",
    content:
      "This is Group. Later you will shift-click two shapes and use it to make them one object — press ⌘G (Ctrl G on Windows).",
    target: 'button[title^="Combine selected objects"]',
    placement: "left",
  },
  {
    id: "compose-object-to-path",
    title: "Object to Path",
    content: "Convert a plain shape into a path so its individual points become editable.",
    target: 'button[title^="Convert a shape"]',
    placement: "left",
  },
  {
    id: "compose-node",
    title: "Pull the shape into form",
    content:
      "Switch to Node / morph and drag the point handles to deform the path into whatever silhouette you need.",
    target: 'button[aria-label="Node / morph"]',
    placement: "right",
  },
  {
    id: "compose-ellipse",
    title: "Add a second shape",
    content:
      "Now press E and draw an ellipse close to the rectangle. You need two shapes to combine.",
    target: 'button[aria-label="Ellipse"]',
    placement: "right",
  },
  {
    id: "compose-shift-click",
    title: "Select both shapes",
    content:
      "Hold Shift and click the ellipse and the rectangle on the canvas so both are selected together.",
    target: ".canvas-area",
    placement: "bottom",
  },
  {
    id: "compose-group",
    title: "Combine them",
    content:
      "Press ⌘G or click Group. The two shapes become one object that moves and exports together.",
    target: 'button[title^="Combine selected objects"]',
    placement: "left",
  },
  {
    id: "compose-export",
    title: "Export one SVG",
    content: "Click Download to export the combined artwork as a single SVG file.",
    target: "button[data-svg-primary]",
    placement: "bottom",
  },
];

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Fill the URL field, run the inspector, and wait for the report to mount. */
async function typeAndInspectExample(): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="URL to inspect"]');
  if (!input) return;
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  const setValue: ((value: string) => void) | undefined = descriptor?.set?.bind(input);
  setValue?.("https://github.com");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await wait(250);
  document.querySelector<HTMLButtonElement>('button[data-tour="inspect-button"]')?.click();
  for (let attempt = 0; attempt < 24; attempt += 1) {
    if (document.querySelector('.inspect-tabs[aria-label="Inspection views"]')) return;
    if (document.querySelector(".inspect-error-banner")) return;
    await wait(250);
  }
}

/**
 * A short tour that actually runs an inspection on github.com and then points
 * at the parts of the report that matter most: the share previews, the issues,
 * and the copyable fix prompts.
 */
export const INSPECT_TOUR_STEPS: TourStep[] = [
  {
    id: "inspect-input",
    title: "Start with a URL",
    content:
      "This is the address field. Type the page you want to check — we will use github.com as an example.",
    target: 'input[aria-label="URL to inspect"]',
    placement: "bottom",
  },
  {
    id: "inspect-run",
    title: "Run the inspection",
    content:
      "Click Inspect, or press Enter. It fetches the page and builds a report from its real metadata.",
    target: 'button[data-tour="inspect-button"]',
    placement: "bottom",
  },
  {
    id: "inspect-report",
    title: "The report is ready",
    content:
      "You now have Previews, Assets, Meta tags, Fixes and Checks. We will focus on the parts that help you spot and repair problems.",
    target: '.inspect-tabs[aria-label="Inspection views"]',
    placement: "bottom",
    before: typeAndInspectExample,
  },
  {
    id: "inspect-google",
    title: "Google preview",
    content:
      "This is the card Google shows in search results: the title, description and image it picked up.",
    target: '.inspect-tabs[aria-label="Platform previews"] button:nth-of-type(1)',
    placement: "bottom",
  },
  {
    id: "inspect-twitter",
    title: "X / Twitter preview",
    content:
      "The card people see when the link is posted on X. It often uses different tags from Google, so check both.",
    target: '.inspect-tabs[aria-label="Platform previews"] button:nth-of-type(2)',
    placement: "bottom",
  },
  {
    id: "inspect-other-platforms",
    title: "Other platforms",
    content:
      "Facebook, Discord, LinkedIn, WhatsApp, Slack and Telegram are one click away if you need to check them too.",
    target: '.inspect-tabs[aria-label="Platform previews"]',
    placement: "bottom",
  },
  {
    id: "inspect-issues",
    title: "Issues at a glance",
    content:
      "This panel sums up what is wrong with the page. Copy for agent gives you a brief you can hand straight to an assistant.",
    target: ".inspect-meta-head",
    placement: "left",
  },
  {
    id: "inspect-fixes",
    title: "Fixes",
    content:
      "Every issue comes with the exact change to make and an agent prompt you can copy to fix it.",
    target: '.inspect-tabs[aria-label="Inspection views"] button:nth-of-type(4)',
    placement: "bottom",
  },
  {
    id: "inspect-checks",
    title: "Checks",
    content:
      "Checks shows which social tags passed and which failed — useful for a quick health read before you publish.",
    target: '.inspect-tabs[aria-label="Inspection views"] button:nth-of-type(5)',
    placement: "bottom",
  },
  {
    id: "inspect-copy-prompt",
    title: "Copy the fix prompt",
    content:
      "Open Fixes and copy the agent prompt for an issue, then paste it into your coding assistant to have it repaired.",
    target: ".inspect-copy-mini",
    placement: "bottom",
  },
];

async function generateBrandKit(): Promise<void> {
  document.querySelector<HTMLButtonElement>('button[data-tour="generate"]')?.click();
  for (let attempt = 0; attempt < 24; attempt += 1) {
    if (document.querySelector(".brand-results")) return;
    if (document.querySelector(".brand-error")) return;
    await wait(250);
  }
}

/** A deliberately short tour: source mark, card editor, generate, done. */
export const BRAND_TOUR_STEPS: TourStep[] = [
  {
    id: "brand-source",
    title: "Pick the starting mark",
    content:
      "Start here. Choose the transparent SVG or PNG that the whole kit is built from — it is stored in this project for the other tools.",
    target: 'button[data-tour="choose-source"]',
    placement: "bottom",
  },
  {
    id: "brand-mark-preview",
    title: "Your mark is ready",
    content:
      "The selected mark is previewed here. You can swap it later without rebuilding the rest of the form.",
    target: ".brand-mark-preview",
    placement: "bottom",
  },
  {
    id: "brand-colors",
    title: "Set the colours",
    content:
      "Change the plate, theme and background colours here. The social card preview updates as you go.",
    target: 'input[aria-label="Plate color hex value"]',
    placement: "bottom",
  },
  {
    id: "brand-og-preview",
    title: "The social card",
    content:
      "This is the Open Graph image people see when your link is shared. Click it to design the card yourself.",
    target: ".brand-og-preview",
    placement: "bottom",
  },
  {
    id: "brand-open-editor",
    title: "OG Images",
    content:
      "The card has its own page, OG Images, where you lay it out by hand or let an agent do it. The finished card comes back here by itself.",
    target: 'button[data-tour="open-og-editor"]',
    placement: "bottom",
  },
  {
    id: "brand-generate",
    title: "Generate the kit",
    content:
      "Now hit Generate. It builds the favicons, app icons, social card and manifest together.",
    target: 'button[data-tour="generate"]',
    placement: "bottom",
    before: generateBrandKit,
  },
  {
    id: "brand-results",
    title: "Here are your assets",
    content:
      "These files are added to the project library. Save all if you want to keep the whole set together.",
    target: ".brand-results",
    placement: "bottom",
  },
];

/** Expo keeps it short: source, two colours, two previews, generate. */
export const EXPO_TOUR_STEPS: TourStep[] = [
  {
    id: "expo-source",
    title: "Pick the primary logo",
    content:
      "Start here. Choose the logo every icon and splash screen will be built from — you can reuse a mark already in this project.",
    target: 'button[data-tour="change-source"]',
    placement: "bottom",
  },
  {
    id: "expo-brand-color",
    title: "Set the brand colour",
    content:
      "This tints the adaptive and notification icons. Change it once and the previews update together.",
    target: 'input[aria-label="Brand color hex value"]',
    placement: "bottom",
  },
  {
    id: "expo-splash-color",
    title: "Set the splash background",
    content:
      "This is the colour behind the splash logo on both platforms. The other fields can stay as they are for now.",
    target: 'input[aria-label="Splash background hex value"]',
    placement: "bottom",
  },
  {
    id: "expo-previews",
    title: "Icon and splash previews",
    content:
      "Once a logo is chosen, this column shows the app icon and the splash screen on a phone. Click a preview to zoom into its edges.",
    target: ".expo-layout",
    placement: "bottom",
  },
  {
    id: "expo-generate",
    title: "Generate the set",
    content:
      "That is the essentials. Hit Generate to add every icon and splash screen to this project's asset library.",
    target: 'button[data-tour="generate"]',
    placement: "bottom",
  },
];

/** Studio in seven steps: slices, a shape, layers, devices, clone, export. */
export const STUDIO_TOUR_STEPS: TourStep[] = [
  {
    id: "studio-slices",
    title: "These are your slices",
    content:
      "The dotted zones on the board are scene slices. Each one becomes its own screenshot when you export.",
    target: '[data-testid="canvas"]',
    placement: "right",
  },
  {
    id: "studio-add-shape",
    title: "Add something to a slice",
    content:
      "Elements are added from the left panel. Try Shape and pick a rectangle — it drops onto the selected slice.",
    target: 'button[data-tour="add-shape"]',
    placement: "right",
  },
  {
    id: "studio-shape-result",
    title: "It is on the board",
    content:
      "Anything you place inside a slice becomes part of that slice's exported image, alongside the device frame.",
    target: '[data-testid="canvas"]',
    placement: "right",
  },
  {
    id: "studio-layers",
    title: "Layers to manipulate things",
    content:
      "Everything on the board is listed here. Select a layer to move it, change it, restack it or remove it.",
    target: '[data-tour="layers"]',
    placement: "right",
  },
  {
    id: "studio-devices",
    title: "Pick a device family",
    content:
      "Add phone, tablet, foldable or desktop frames from here. Android is shown; Apple and Desktop sit just below it.",
    target: '[data-tour="android-devices"]',
    placement: "right",
  },
  {
    id: "studio-clone",
    title: "Clone for another version",
    content:
      "Clone the strip to make another version: for Android or Apple, or in the tablet or Chromebook size for Google Play.",
    target: 'button[data-testid="clone-board"]',
    placement: "bottom",
  },
  {
    id: "studio-export",
    title: "Export the board",
    content:
      "That is the essentials. Hit Export and every slice is saved to your project folder as its own PNG, ready for the store listing.",
    target: 'button[data-testid="export-board"]',
    placement: "bottom",
  },
];

export interface QuickStart {
  slug: string;
  workflow: number;
}

export const QUICK_STARTS: QuickStart[] = [
  { slug: "compose", workflow: 0 },
  { slug: "brand", workflow: 0 },
  { slug: "og", workflow: 0 },
  { slug: "studio", workflow: 0 },
  { slug: "web-store", workflow: 0 },
  { slug: "inspect", workflow: 0 },
  { slug: "expo", workflow: 0 },
  { slug: "sound", workflow: 0 },
];

/** Sentences in the guides where a tool name should be a live link. */
export const HELP_TEXT_LINKS: Record<string, { label: string; slug: string }> = {
  "Designing a logo from scratch — bring a source mark or draw one in Icon Compose.": {
    label: "Icon Compose",
    slug: "compose",
  },
  "Building an Open Graph card that matches your brand — generate one automatically or design your own in OG Images.":
    {
      label: "OG Images",
      slug: "og",
    },
};

export const HELP_TOOL_PACKAGES: Record<string, string> = {
  compose: "svg-compose",
  inspect: "social-inspect",
  brand: "brand-assets",
  og: "og-images",
  expo: "expo-assets",
  studio: "screenshot-studio",
  "web-store": "web-store",
  sound: "cabra-sound",
};

export function getHelpGuide(slug: string): HelpGuide | undefined {
  return HELP_GUIDES.find((guide) => guide.slug === slug);
}

export function tourStepsFor(guide: HelpGuide): TourStep[] {
  if (guide.slug === "compose") return COMPOSE_TOUR_STEPS;
  if (guide.slug === "inspect") return INSPECT_TOUR_STEPS;
  if (guide.slug === "brand") return BRAND_TOUR_STEPS;
  if (guide.slug === "expo") return EXPO_TOUR_STEPS;
  if (guide.slug === "studio") return STUDIO_TOUR_STEPS;

  const steps: TourStep[] = [
    {
      id: `${guide.slug}-intro`,
      title: `Welcome to ${guide.name}`,
      content: guide.whatItIs,
      target: "body",
      placement: "center",
    },
  ];
  let index = 0;
  for (const control of guide.controls) {
    index += 1;
    steps.push({
      id: `${guide.slug}-${index}`,
      title: `${control.title}${control.keys.length ? ` · ${control.keys.join(" / ")}` : ""}`,
      content: control.tour ?? control.detail,
      target: control.target ?? "body",
      placement: control.target ? "auto" : "center",
    });
  }
  return steps;
}
