#!/usr/bin/env node
// Fills docs/whats-new.mdx on the fork from the What's New page docs.ravendb.net publishes.
// Upstream regenerates that page at release time from an API the fork has no address for,
// so the committed file stops at an old release. On any failure the committed file stays.
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { CURRENT_VERSION } = require("./lib/version-policy.js");

const SOURCE = `https://docs.ravendb.net/${CURRENT_VERSION}/whats-new`;
const TARGET = new URL("../docs/whats-new.mdx", import.meta.url);

const CODE = /(^|\n)(```|~~~)[^\n]*\n[\s\S]*?\n\2(?=\n|$)|`[^`\n]*`/g;
const KEEP_TAG = /^<\/?\s*hr\s*\/?>$/i;

function escapeForMdx(text) {
    return text
        .replace(/<[^<>\n]*>|[<>{}]/g, (match) => {
            if (KEEP_TAG.test(match)) return match;
            return match.replace(/[<>{}]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "{": "\\{", "}": "\\}" })[c]);
        });
}

export function toMdx(markdown, frontMatter) {
    const body = markdown
        .replace(/^---\n[\s\S]*?\n---\n/, "")
        .replace(/^\s*# .*\n/, "")
        .replace(/^\s*> RavenDB publishes an official agent skill.*\n/, "")
        .replace(/\]\((https:\/\/docs\.ravendb\.net\/[^)\s]*?)\.md(#[^)\s]*)?\)/g, "]($1$2)")
        .trimStart();

    let out = "";
    let last = 0;
    for (const match of body.matchAll(CODE)) {
        out += escapeForMdx(body.slice(last, match.index)) + match[0];
        last = match.index + match[0].length;
    }
    out += escapeForMdx(body.slice(last));
    return frontMatter + "\n" + out;
}

async function main() {
    const current = await readFile(TARGET, "utf8");
    const frontMatter = current.match(/^---\n[\s\S]*?\n---\n/)?.[0];
    if (!frontMatter) throw new Error("docs/whats-new.mdx has no front matter");

    const response = await fetch(SOURCE, { headers: { Accept: "text/markdown" }, signal: AbortSignal.timeout(30000) });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("text/markdown")) {
        throw new Error(`${SOURCE} answered ${response.status} ${type}`);
    }
    const markdown = await response.text();
    if (!/^## \d+\.\d+/m.test(markdown)) throw new Error(`${SOURCE} has no release headings`);

    await writeFile(TARGET, toMdx(markdown, frontMatter));
    console.log(`docs/whats-new.mdx now starts at ${markdown.match(/^## (.*)$/m)[1]}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((error) => {
        console.warn(`::warning::What's New kept as committed: ${error.message}`);
    });
}
