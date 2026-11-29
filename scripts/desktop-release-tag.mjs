import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const packagePath = new URL("../package.json", import.meta.url);
const bumpKind = process.argv[2];

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function parse(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) {
    throw new Error(`Expected a version like 0.2.0, got ${version}`);
  }
  return match.slice(1).map(Number);
}

function compare(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function format(parts) {
  return parts.join(".");
}

function bump(version, kind) {
  const parts = parse(version);
  if (kind === "major") return format([parts[0] + 1, 0, 0]);
  if (kind === "minor") return format([parts[0], parts[1] + 1, 0]);
  if (kind === "patch") return format([parts[0], parts[1], parts[2] + 1]);
  throw new Error("Pass major, minor, or patch");
}

const pkg = JSON.parse(readFileSync(packagePath, "utf8"));

if (bumpKind) {
  const next = bump(pkg.version, bumpKind);
  pkg.version = next;
  writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`Bumped package.json to ${next}. Commit and push, then run pnpm desktop:release.`);
  process.exit(0);
}

const version = pkg.version;
parse(version);
const tag = `v${version}`;

const headVersion = git("show", "HEAD:package.json");
if (JSON.parse(headVersion).version !== version) {
  throw new Error("Commit the package.json version before tagging.");
}

const tags = git("tag", "-l", "v*", "--sort=-v:refname")
  .split("\n")
  .filter(Boolean);

if (tags.includes(tag)) {
  console.log(`${tag} already exists.`);
  process.exit(0);
}

const latest = tags
  .map((name) => name.slice(1))
  .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
  .sort((left, right) => compare(parse(right), parse(left)))[0];

if (latest && compare(parse(version), parse(latest)) < 0) {
  throw new Error(`${version} is behind the latest tag v${latest}.`);
}

git("tag", tag);
git("push", "origin", tag);
console.log(`Pushed ${tag}. The desktop release workflow will start from that tag.`);
