import * as stylex from "@stylexjs/stylex";
//#region ../site-constants/src/site.ts
const siteConfig = {
	name: "Dennis Waweru",
	title: "Dennis Kinuthia",
	/** Public brand / handle shown in nav, footer, and SEO keywords. */
	brand: "tigawanna",
	role: "Full Stack TypeScript Developer",
	description: "Crafting exceptional web experiences with full-stack TypeScript. Based in Nairobi, Kenya.",
	locationLabel: "Based in",
	location: "Nairobi",
	contactHeading: "Let's build your next system.",
	/** Short footer blurb under the brand wordmark. */
	tagline: "Full-stack TypeScript, warm interfaces, strict systems, and occasionally a creature feature.",
	contactBlurb: "Open to projects, collaborations, and useful conversations about TypeScript, product architecture, and web systems in a freelance/fixed/fulltime term capacity",
	navItems: [
		{
			label: "About",
			href: "#about"
		},
		{
			label: "Skills",
			href: "#skills"
		},
		{
			label: "Projects",
			href: "#projects"
		},
		{
			label: "Articles",
			href: "#articles"
		},
		{
			label: "Infodiet",
			href: "#infodiet"
		},
		{
			label: "Journal",
			href: "#journal"
		},
		{
			label: "Contact",
			href: "#contact"
		}
	],
	links: {
		github: "https://github.com/tigawanna",
		linkedin: "https://linkedin.com/in/dennis-kinuthia-waweru",
		x: "https://x.com/tigawanna",
		devto: "https://dev.to/tigawanna",
		email: "denniskinuthiawaweru@gmail.com",
		emailTo: "mailto:denniskinuthiawaweru@gmail.com",
		website: "https://tigawanna-portfolio.vercel.app"
	},
	techSkills: [
		"React & Next.js",
		"TypeScript",
		"TanStack Start",
		"GraphQL",
		"Node.js",
		"Tailwind CSS",
		"React Native",
		"REST APIs",
		"Prisma & Drizzle",
		"Authentication",
		"State Management",
		"Testing",
		"CI/CD",
		"Performance",
		"Accessibility"
	],
	assets: {
		favicon: "/favicon.ico",
		appleTouchIcon: "/apple-icon.png",
		icon: "/icon.svg",
		/** Circular avatar (credit badge, OG, etc.). */
		avatar: "/me-circle.png",
		ogImage: "/opengraph-image.png",
		ogImageAlt: "image of dennis kinuthia, a fullstack software developer"
	}
};
//#endregion
//#region src/core/profile.ts
/**
* Slim profile snapshot baked from `@repo/site-constants` at build time.
* Consumers of the published package do not depend on the private workspace package.
*/
const creditProfile = {
	name: siteConfig.name,
	title: siteConfig.title,
	brand: siteConfig.brand,
	role: siteConfig.role,
	description: siteConfig.description,
	locationLabel: siteConfig.locationLabel,
	location: siteConfig.location,
	tagline: siteConfig.tagline,
	contactBlurb: siteConfig.contactBlurb,
	avatarUrl: new URL(siteConfig.assets.avatar, `${siteConfig.links.website}/`).href,
	links: {
		github: siteConfig.links.github,
		linkedin: siteConfig.links.linkedin,
		x: siteConfig.links.x,
		website: siteConfig.links.website,
		email: siteConfig.links.email,
		emailTo: siteConfig.links.emailTo,
		devto: siteConfig.links.devto
	}
};
//#endregion
//#region src/core/constants.ts
/** Default floating trigger copy. */
const DEFAULT_CREDIT_LABEL = `Built with ❤️ by ${creditProfile.brand}`;
/** Custom element tag name. */
const CREDIT_ELEMENT_TAG = "tigawanna-credit";
/** Attribute that marks the host root (also used by the CSS dark-mode bridge). */
const CREDIT_ROOT_ATTR = "data-tigawanna-credit";
/** Attribute holding the id used by `aria-labelledby`. */
const CREDIT_TITLE_ID_ATTR = "data-credit-title-id";
let counter = 0;
/** Create a collision-resistant id for the dialog title. */
function createCreditId() {
	counter += 1;
	return `tigawanna-credit-title-${counter}-${Math.random().toString(36).slice(2, 8)}`;
}
//#endregion
//#region src/styles.stylex.ts
const styles = {
	root: {
		"styles__styles.root": "styles__styles.root",
		"colorScheme-kQNsl9": "twc14xwphu",
		"fontFamily-kMv6JI": "twc1pdkpmf",
		"lineHeight-kLWn49": "twc1evy7pa",
		"boxSizing-kB7OPa": "twc9f619",
		"color-kMwMTN": "twc11fpmx1",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:23"
	},
	anchor: {
		"styles__styles.anchor": "styles__styles.anchor",
		"position-kVAEAm": "twcixxii4",
		"zIndex-kY2c9j": "twc1a733ie",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:33"
	},
	inline: {
		"styles__styles.inline": "styles__styles.inline",
		"position-kVAEAm": "twc1uhb9sk",
		"zIndex-kY2c9j": "twc1swf91x",
		"display-k1xSpc": "twc3nfvp2",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:38"
	},
	bottomRight: {
		"styles__styles.bottomRight": "styles__styles.bottomRight",
		"bottom-krVfgx": "twc24nu2v",
		"right-kCIrl2": "twc1sbfeta",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:43"
	},
	bottomLeft: {
		"styles__styles.bottomLeft": "styles__styles.bottomLeft",
		"bottom-krVfgx": "twc24nu2v",
		"left-kbCHJM": "twccetk10",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:47"
	},
	topRight: {
		"styles__styles.topRight": "styles__styles.topRight",
		"top-k87sOh": "twc12o47qk",
		"right-kCIrl2": "twc1sbfeta",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:51"
	},
	topLeft: {
		"styles__styles.topLeft": "styles__styles.topLeft",
		"top-k87sOh": "twc12o47qk",
		"left-kbCHJM": "twccetk10",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:55"
	},
	trigger: {
		"styles__styles.trigger": "styles__styles.trigger",
		"display-k1xSpc": "twc3nfvp2",
		"alignItems-kGNEyG": "twc6s0dn4",
		"gap-kOIVth": "twc13z6uf9",
		"margin-kogj98": "twc1ghz6dp",
		"paddingBlock-k8WAf4": "twc18g2hj5",
		"paddingInline-kg3NbH": "twc1ryrjj2",
		"borderWidth-kMzoRj": "twcmkeg23",
		"borderStyle-ksu8eU": "twc1y0btm7",
		"borderColor-kVAM5u": "twc1uuysw0",
		"borderRadius-kaIpWk": "twc17vr7n5",
		"backgroundColor-kWkggS": "twc1x2jxr1",
		"color-kMwMTN": "twc2ygiiw",
		"fontSize-kGuDYH": "twc1dcheo9",
		"fontWeight-k63SB2": "twck50ysn",
		"lineHeight-kLWn49": "twc132q4wb",
		"cursor-kkrTdU": "twc1ypdohk",
		"boxShadow-kGVxlE": "twc1n2v1ns",
		"backdropFilter-k6WDB": "twc1dmgsgi",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:60"
	},
	triggerHover: {
		"styles__styles.triggerHover": "styles__styles.triggerHover",
		":hover_backgroundColor-kGzVvX": "twc5txgri",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:80"
	},
	backdrop: {
		"styles__styles.backdrop": "styles__styles.backdrop",
		"position-kVAEAm": "twcixxii4",
		"inset-kpwlN0": "twc10a8y8t",
		"zIndex-kY2c9j": "twc3jj7dd",
		"margin-kogj98": "twc1ghz6dp",
		"padding-kmVPX3": "twc1717udv",
		"borderWidth-kMzoRj": "twcc342km",
		"backgroundColor-kWkggS": "twc1ko9emx",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:86"
	},
	panel: {
		"styles__styles.panel": "styles__styles.panel",
		"position-kVAEAm": "twcixxii4",
		"zIndex-kY2c9j": "twc16oht73",
		"display-k1xSpc": "twc78zum5",
		"flexDirection-kXwgrk": "twcdt5ytf",
		"gap-kOIVth": "twc8233eu",
		"margin-kogj98": "twc1ghz6dp",
		"padding-kmVPX3": "twcomzojh",
		"borderWidth-kMzoRj": "twcmkeg23",
		"borderStyle-ksu8eU": "twc1y0btm7",
		"borderColor-kVAM5u": "twc1uuysw0",
		"backgroundColor-kWkggS": "twc1x2jxr1",
		"color-kMwMTN": "twc2ygiiw",
		"boxShadow-kGVxlE": "twcw2w27z",
		"boxSizing-kB7OPa": "twc9f619",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:96"
	},
	panelDialog: {
		"styles__styles.panelDialog": "styles__styles.panelDialog",
		"top-k87sOh": "twcwa60dl",
		"left-kbCHJM": "twc1nrll8i",
		"transform-k3aq6I": "twc11lhmoz",
		"width-kzqmXN": "twc5gnn2w",
		"maxHeight-kskxy": "twc1h1l1l9",
		"borderRadius-kaIpWk": "twc1pe5bu1",
		"overflowY-kORKVm": "twc1odjw0f",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:112"
	},
	panelSheet: {
		"styles__styles.panelSheet": "styles__styles.panelSheet",
		"left-kbCHJM": "twcu96u03",
		"right-kCIrl2": "twc3m8u43",
		"bottom-krVfgx": "twc1ey2m1c",
		"width-kzqmXN": "twch8yej3",
		"maxHeight-kskxy": "twc1tpfkbi",
		"borderTopLeftRadius-kIxVMA": "twc1btnbaj",
		"borderTopRightRadius-ksF3WI": "twc1hxwpk9",
		"borderBottomLeftRadius-kqGeR4": "twcfrllxf",
		"borderBottomRightRadius-kYm2EN": "twcjppbhk",
		"overflowY-kORKVm": "twc1odjw0f",
		"paddingBottom-kGO01o": "twcss34iq",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:121"
	},
	header: {
		"styles__styles.header": "styles__styles.header",
		"display-k1xSpc": "twc78zum5",
		"alignItems-kGNEyG": "twc1cy8zhl",
		"justifyContent-kjj79g": "twc1qughib",
		"gap-kOIVth": "twc8233eu",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:135"
	},
	headerMain: {
		"styles__styles.headerMain": "styles__styles.headerMain",
		"display-k1xSpc": "twc78zum5",
		"alignItems-kGNEyG": "twc6s0dn4",
		"gap-kOIVth": "twc8233eu",
		"minWidth-k7Eaqz": "twceuugli",
		"flex-kUk6DE": "twc12lumcd",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:141"
	},
	avatar: {
		"styles__styles.avatar": "styles__styles.avatar",
		"flexShrink-kmuXW": "twc2lah0s",
		"width-kzqmXN": "twcb1qrhf",
		"height-kZKoxP": "twc12hms15",
		"borderRadius-kaIpWk": "twc10hpsqq",
		"objectFit-kVIFPx": "twcl1xv1r",
		"display-k1xSpc": "twc1lliihq",
		"backgroundColor-kWkggS": "twcyrz0w3",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:148"
	},
	headerText: {
		"styles__styles.headerText": "styles__styles.headerText",
		"display-k1xSpc": "twc78zum5",
		"flexDirection-kXwgrk": "twcdt5ytf",
		"gap-kOIVth": "twc1i0ffca",
		"minWidth-k7Eaqz": "twceuugli",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:157"
	},
	title: {
		"styles__styles.title": "styles__styles.title",
		"margin-kogj98": "twc1ghz6dp",
		"fontSize-kGuDYH": "twc1c3i2sq",
		"fontWeight-k63SB2": "twc1s688f",
		"lineHeight-kLWn49": "twcwn7fz2",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:163"
	},
	subtitle: {
		"styles__styles.subtitle": "styles__styles.subtitle",
		"margin-kogj98": "twc1ghz6dp",
		"fontSize-kGuDYH": "twckpwil5",
		"color-kMwMTN": "twcbl62dw",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:169"
	},
	close: {
		"styles__styles.close": "styles__styles.close",
		"display-k1xSpc": "twc3nfvp2",
		"alignItems-kGNEyG": "twc6s0dn4",
		"justifyContent-kjj79g": "twcl56j7k",
		"flexShrink-kmuXW": "twc2lah0s",
		"width-kzqmXN": "twcs5h3dt",
		"height-kZKoxP": "twcettwda",
		"margin-kogj98": "twc1ghz6dp",
		"padding-kmVPX3": "twc1717udv",
		"borderWidth-kMzoRj": "twcc342km",
		"borderRadius-kaIpWk": "twc17vr7n5",
		"backgroundColor-kWkggS": "twcjbqb8w",
		"color-kMwMTN": "twc1heor9g",
		"cursor-kkrTdU": "twc1ypdohk",
		"fontSize-kGuDYH": "twc1603h9y",
		"lineHeight-kLWn49": "twco5v014",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:174"
	},
	brand: {
		"styles__styles.brand": "styles__styles.brand",
		"margin-kogj98": "twc1ghz6dp",
		"fontSize-kGuDYH": "twcboafo0",
		"fontWeight-k63SB2": "twc1s688f",
		"letterSpacing-kb6lSQ": "twc1vyo3qp",
		"textTransform-kP9fke": "twctvhhri",
		"color-kMwMTN": "twc10ggkrx",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:192"
	},
	body: {
		"styles__styles.body": "styles__styles.body",
		"margin-kogj98": "twc1ghz6dp",
		"fontSize-kGuDYH": "twc6u19be",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:200"
	},
	meta: {
		"styles__styles.meta": "styles__styles.meta",
		"margin-kogj98": "twc1ghz6dp",
		"fontSize-kGuDYH": "twc1dcheo9",
		"color-kMwMTN": "twcbl62dw",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:204"
	},
	socialRow: {
		"styles__styles.socialRow": "styles__styles.socialRow",
		"display-k1xSpc": "twc78zum5",
		"flexWrap-kwnvtZ": "twc1a02dak",
		"gap-kOIVth": "twc1neeqzj",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:210"
	},
	socialLink: {
		"styles__styles.socialLink": "styles__styles.socialLink",
		"display-k1xSpc": "twc3nfvp2",
		"alignItems-kGNEyG": "twc6s0dn4",
		"justifyContent-kjj79g": "twcl56j7k",
		"width-kzqmXN": "twc1s4ejo4",
		"height-kZKoxP": "twck8t5le",
		"borderWidth-kMzoRj": "twcmkeg23",
		"borderStyle-ksu8eU": "twc1y0btm7",
		"borderColor-kVAM5u": "twc1uuysw0",
		"borderRadius-kaIpWk": "twc17vr7n5",
		"backgroundColor-kWkggS": "twcyrz0w3",
		"color-kMwMTN": "twc1heor9g",
		"textDecoration-kybGjl": "twc1hl2dhg",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:215"
	},
	cta: {
		"styles__styles.cta": "styles__styles.cta",
		"display-k1xSpc": "twc3nfvp2",
		"alignItems-kGNEyG": "twc6s0dn4",
		"justifyContent-kjj79g": "twcl56j7k",
		"width-kzqmXN": "twch8yej3",
		"boxSizing-kB7OPa": "twc9f619",
		"margin-kogj98": "twc1ghz6dp",
		"marginTop-keoZOQ": "twc1tbvfm1",
		"paddingBlock-k8WAf4": "twc8fiyw4",
		"paddingInline-kg3NbH": "twcnxx81d",
		"borderWidth-kMzoRj": "twcc342km",
		"borderRadius-kaIpWk": "twc17vr7n5",
		"backgroundColor-kWkggS": "twc1y4y8s6",
		"color-kMwMTN": "twchspzdo",
		"fontSize-kGuDYH": "twckpwil5",
		"fontWeight-k63SB2": "twc1s688f",
		"textDecoration-kybGjl": "twc1hl2dhg",
		"cursor-kkrTdU": "twc1ypdohk",
		$$css: "@tigawanna/credit:src/styles.stylex.ts:230"
	}
};
//#endregion
//#region src/core/social.ts
const stroked = (body) => `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const filled = (body) => `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true">${body}</svg>`;
const globe = stroked(`<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18"/>`);
const github = filled(`<path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.48 0-.24-.01-.87-.01-1.7-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.7 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0 1 12 6.8c.85 0 1.71.12 2.51.35 1.9-1.32 2.74-1.05 2.74-1.05.55 1.4.21 2.44.1 2.7.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.8-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .26.18.58.69.48A10.03 10.03 0 0 0 22 12.26C22 6.58 17.52 2 12 2Z"/>`);
const x = filled(`<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.727-8.835L1.254 2.25H8.08l4.253 5.622L18.244 2.25Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z"/>`);
const linkedin = filled(`<path d="M4.98 3.5C4.98 4.88 3.86 6 2.5 6S0 4.88 0 3.5 1.12 1 2.5 1s2.48 1.12 2.48 2.5zM.24 8.25h4.52V24H.24V8.25zM8.34 8.25h4.33v2.14h.06c.6-1.14 2.08-2.34 4.28-2.34 4.58 0 5.42 3.01 5.42 6.93V24h-4.52v-7.69c0-1.83-.03-4.19-2.55-4.19-2.55 0-2.94 1.99-2.94 4.05V24H8.34V8.25z"/>`);
const devto = filled(`<path d="M7.66 11.1c-.2 0-.3.1-.3.3v1.2c0 .2.1.3.3.3h1.1c.6 0 1.1-.5 1.1-1.1S9.36 10 8.76 10H7.66v1.1Zm8.7-.8h-1.2v3.4h1.2c.7 0 1.2-.6 1.2-1.7s-.5-1.7-1.2-1.7ZM2 5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h20a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H2Zm4.7 8.5c-.7.7-1.7.7-2.6.7H2.9V9.8h1.3c.9 0 1.9 0 2.5.7.5.5.5 1.2.5 1.5s0 1-.5 1.5Zm5.5-3.5H9.3a1.6 1.6 0 0 0-1.6 1.6v1.8a1.6 1.6 0 0 0 1.6 1.6h2.9v-1.3H9.6v-.7h2.4v-1.3H9.6v-.6h2.6V10Zm6.8 4.2c-.4.9-1.2 1.3-2.2 1.3h-2.5V9.8h2.5c1 0 1.8.4 2.2 1.3.3.6.3 1.4.3 1.55 0 .2 0 1-.3 1.55Z"/>`);
const mail = stroked(`<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>`);
/** Compact brand mark used inside the trigger. */
const creditMark = (size = 16) => `<svg viewBox="0 0 220 140" width="${size}" height="${Math.round(size * (140 / 220))}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M28 70C28 42 48 22 76 22C92 22 106 30 114 42" stroke="currentColor" stroke-width="8" stroke-linecap="round"/><path d="M192 70C192 98 172 118 144 118C128 118 114 110 106 98" stroke="currentColor" stroke-width="8" stroke-linecap="round"/><circle cx="110" cy="70" r="22" stroke="currentColor" stroke-width="8"/></svg>`;
const socialLinks = [
	{
		key: "website",
		label: "Website",
		href: creditProfile.links.website,
		external: true,
		icon: globe
	},
	{
		key: "github",
		label: "GitHub",
		href: creditProfile.links.github,
		external: true,
		icon: github
	},
	{
		key: "x",
		label: "X",
		href: creditProfile.links.x,
		external: true,
		icon: x
	},
	{
		key: "linkedin",
		label: "LinkedIn",
		href: creditProfile.links.linkedin,
		external: true,
		icon: linkedin
	},
	{
		key: "devto",
		label: "Dev.to",
		href: creditProfile.links.devto,
		external: true,
		icon: devto
	},
	{
		key: "email",
		label: "Email",
		href: creditProfile.links.emailTo,
		external: false,
		icon: mail
	}
];
//#endregion
//#region src/core/template.ts
/** Join StyleX atomics for a set of rules into a single `class` string. */
const cn = (...rules) => stylex.props(...rules).className ?? "";
const creditClass = {
	root: cn(styles.root),
	anchor: cn(styles.anchor),
	inline: cn(styles.inline),
	trigger: cn(styles.trigger, styles.triggerHover),
	backdrop: cn(styles.backdrop),
	panel: cn(styles.panel),
	panelDialog: cn(styles.panelDialog),
	panelSheet: cn(styles.panelSheet),
	header: cn(styles.header),
	headerMain: cn(styles.headerMain),
	avatar: cn(styles.avatar),
	headerText: cn(styles.headerText),
	title: cn(styles.title),
	subtitle: cn(styles.subtitle),
	close: cn(styles.close),
	brand: cn(styles.brand),
	body: cn(styles.body),
	meta: cn(styles.meta),
	socialRow: cn(styles.socialRow),
	socialLink: cn(styles.socialLink),
	cta: cn(styles.cta)
};
const positionRules = {
	"bottom-right": styles.bottomRight,
	"bottom-left": styles.bottomLeft,
	"top-right": styles.topRight,
	"top-left": styles.topLeft,
	inline: styles.inline
};
/** Class for the trigger wrapper, kept separate so behavior can re-position it. */
function getAnchorClass(position) {
	return position === "inline" ? creditClass.inline : cn(styles.anchor, positionRules[position]);
}
/** Fill in defaults so every renderer sees the same values. */
function resolveProps(props) {
	return {
		position: props.position ?? "bottom-right",
		label: props.label ?? DEFAULT_CREDIT_LABEL,
		defaultOpen: props.defaultOpen ?? false,
		surface: props.surface ?? "auto"
	};
}
/** Escape text interpolated into HTML attributes or text nodes. */
function escapeHtml(value) {
	return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;").replaceAll("'", "&#39;");
}
/** Attributes applied to the root element by every adapter. */
function getCreditRootAttributes(props) {
	const titleId = props.titleId ?? createCreditId();
	return {
		[CREDIT_ROOT_ATTR]: "",
		"data-test": "tigawanna-credit",
		[CREDIT_TITLE_ID_ATTR]: titleId,
		class: creditClass.root,
		...props.defaultOpen ? { "data-credit-open": "" } : {}
	};
}
/** Apply root attributes to an existing DOM node (light DOM, no encapsulation). */
function applyCreditRoot(root, props) {
	for (const [key, value] of Object.entries(getCreditRootAttributes(props))) root.setAttribute(key, value);
}
/** Trigger + wrapper only. Kept separate so the panel can be toggled without re-rendering. */
function renderCreditShellHTML(props) {
	return [
		`<div data-credit-anchor class="${getAnchorClass(props.position)}">`,
		`<button type="button" data-test="tigawanna-credit-trigger" aria-haspopup="dialog" aria-expanded="${props.defaultOpen}" class="${creditClass.trigger}">`,
		`${creditMark(16)}<span>${escapeHtml(props.label)}</span>`,
		`</button>`,
		`</div>`
	].join("");
}
/** Static profile body shown inside the dialog / sheet. */
function renderCreditBodyHTML() {
	const socials = socialLinks.map((link) => `<a href="${escapeHtml(link.href)}" title="${escapeHtml(link.label)}" aria-label="${escapeHtml(link.label)}"${link.external ? " target=\"_blank\" rel=\"noopener noreferrer\"" : ""} data-test="tigawanna-credit-link-${link.key}" class="${creditClass.socialLink}">${link.icon}</a>`).join("");
	return [
		`<p class="${creditClass.brand}">${escapeHtml(creditProfile.brand)}</p>`,
		`<p class="${creditClass.body}">${escapeHtml(creditProfile.description)}</p>`,
		`<p class="${creditClass.meta}">${escapeHtml(creditProfile.locationLabel)} ${escapeHtml(creditProfile.location)}</p>`,
		`<div class="${creditClass.socialRow}">${socials}</div>`,
		`<a href="${escapeHtml(creditProfile.links.website)}" target="_blank" rel="noopener noreferrer" data-test="tigawanna-credit-cta" class="${creditClass.cta}">Visit portfolio</a>`
	].join("");
}
/** Backdrop + panel. `sheet` selects the mobile bottom-sheet styles. */
function renderCreditPanelHTML(props, sheet) {
	const titleId = props.titleId ?? createCreditId();
	return [
		`<button type="button" aria-label="Close credit panel" data-test="tigawanna-credit-backdrop" data-credit-backdrop class="${creditClass.backdrop}"></button>`,
		`<div role="dialog" aria-modal="true" aria-labelledby="${escapeHtml(titleId)}" data-test="${sheet ? "tigawanna-credit-sheet" : "tigawanna-credit-dialog"}" data-credit-panel class="${creditClass.panel} ${sheet ? creditClass.panelSheet : creditClass.panelDialog}">`,
		`<div class="${creditClass.header}">`,
		`<div class="${creditClass.headerMain}">`,
		`<img src="${escapeHtml(creditProfile.avatarUrl)}" alt="" width="44" height="44" decoding="async" data-test="tigawanna-credit-avatar" class="${creditClass.avatar}">`,
		`<div class="${creditClass.headerText}">`,
		`<h2 id="${escapeHtml(titleId)}" class="${creditClass.title}">${escapeHtml(creditProfile.name)}</h2>`,
		`<p class="${creditClass.subtitle}">${escapeHtml(creditProfile.role)}</p>`,
		`</div></div>`,
		`<button type="button" aria-label="Close" data-test="tigawanna-credit-close" class="${creditClass.close}">×</button>`,
		`</div>`,
		renderCreditBodyHTML(),
		`</div>`
	].join("");
}
/**
* Full SSR-safe markup for the badge root's *children*.
* The root element itself is rendered by the adapter (div / custom element).
*/
function renderCreditHTML(props = {}) {
	const resolved = resolveProps(props);
	const titleId = props.titleId ?? createCreditId();
	const renderProps = {
		...resolved,
		titleId
	};
	const sheet = resolved.surface === "sheet";
	return [renderCreditShellHTML(renderProps), resolved.defaultOpen ? renderCreditPanelHTML(renderProps, sheet) : ""].join("");
}
//#endregion
//#region src/core/upgrade.ts
const MOBILE_QUERY = "(max-width: 768px)";
/** Prevents double-binding when an adapter (or React StrictMode) re-runs an effect. */
const controllers = /* @__PURE__ */ new WeakMap();
/**
* Attach interactivity to markup produced by `renderCreditHTML`.
* Works with plain DOM, the `<tigawanna-credit>` element, and framework wrappers.
*/
function upgradeCredit(root, options) {
	controllers.get(root)?.destroy();
	let disposed = false;
	const win = typeof window === "undefined" ? null : window;
	const media = win && typeof win.matchMedia === "function" ? win.matchMedia(MOBILE_QUERY) : null;
	const getOpen = () => root.hasAttribute("data-credit-open");
	const renderProps = () => ({
		...resolveProps(options.getProps()),
		titleId: options.titleId
	});
	const isSheet = () => {
		const { surface } = renderProps();
		return surface === "sheet" || surface === "auto" && Boolean(media?.matches);
	};
	function sync() {
		if (disposed) return;
		const props = renderProps();
		const open = getOpen();
		const sheet = isSheet();
		root.querySelector("[data-credit-anchor]")?.setAttribute("class", getAnchorClass(props.position));
		const trigger = root.querySelector("[data-test=\"tigawanna-credit-trigger\"]");
		const label = trigger?.querySelector("span");
		if (label) label.textContent = props.label;
		trigger?.setAttribute("aria-expanded", String(open));
		const panel = root.querySelector("[data-credit-panel]");
		if (open) {
			if (!panel) root.insertAdjacentHTML("beforeend", renderCreditPanelHTML(props, sheet));
			else {
				panel.setAttribute("class", `${creditClass.panel} ${sheet ? creditClass.panelSheet : creditClass.panelDialog}`);
				panel.setAttribute("data-test", sheet ? "tigawanna-credit-sheet" : "tigawanna-credit-dialog");
			}
		} else {
			panel?.remove();
			root.querySelector("[data-credit-backdrop]")?.remove();
		}
	}
	function setOpen(next) {
		if (disposed || next === getOpen()) return;
		if (next) root.setAttribute("data-credit-open", "");
		else root.removeAttribute("data-credit-open");
		sync();
		root.dispatchEvent(new CustomEvent(next ? "credit-open" : "credit-close", {
			bubbles: true,
			composed: true
		}));
	}
	function onClick(event) {
		const target = event.target;
		if (!(target instanceof Element)) return;
		if (target.closest("[data-test=\"tigawanna-credit-trigger\"]")) {
			setOpen(true);
			return;
		}
		if (target.closest("[data-test=\"tigawanna-credit-backdrop\"]") || target.closest("[data-test=\"tigawanna-credit-close\"]")) setOpen(false);
	}
	function onKeyDown(event) {
		if (event.key === "Escape") setOpen(false);
	}
	function onMediaChange() {
		if (getOpen()) sync();
	}
	root.addEventListener("click", onClick);
	win?.addEventListener("keydown", onKeyDown);
	media?.addEventListener("change", onMediaChange);
	sync();
	const controller = {
		getOpen,
		setOpen,
		sync,
		destroy() {
			if (disposed) return;
			disposed = true;
			root.removeEventListener("click", onClick);
			win?.removeEventListener("keydown", onKeyDown);
			media?.removeEventListener("change", onMediaChange);
			if (controllers.get(root) === controller) controllers.delete(root);
		}
	};
	controllers.set(root, controller);
	return controller;
}
//#endregion
export { creditProfile as _, getAnchorClass as a, renderCreditHTML as c, resolveProps as d, CREDIT_ELEMENT_TAG as f, createCreditId as g, DEFAULT_CREDIT_LABEL as h, escapeHtml as i, renderCreditPanelHTML as l, CREDIT_TITLE_ID_ATTR as m, applyCreditRoot as n, getCreditRootAttributes as o, CREDIT_ROOT_ATTR as p, creditClass as r, renderCreditBodyHTML as s, upgradeCredit as t, renderCreditShellHTML as u };

