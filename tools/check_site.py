#!/usr/bin/env python3
"""Check local links and original post URLs after a Jekyll build."""

import json
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

ROOT = Path(__file__).resolve().parents[1]
HOST = "ykfire.github.io"


class LinkChecker(HTMLParser):
    def __init__(self, page, files):
        super().__init__()
        self.page = page
        self.files = files
        self.errors = []

    def handle_starttag(self, tag, attrs):
        for attr, value in attrs:
            if attr not in {"href", "src", "poster", "data-src"} or not value:
                continue
            url = urlsplit(urljoin(f"https://{HOST}{self.page}", value.strip()))
            if url.scheme not in {"http", "https"} or url.hostname != HOST:
                continue
            path = unquote(url.path)
            if path not in self.files and f"{path.rstrip('/')}/index.html" not in self.files:
                self.errors.append(f"{self.page}:{self.getpos()[0]} missing {attr}={value}")


def check(site):
    files = {"/" + p.relative_to(site).as_posix() for p in site.rglob("*") if p.is_file()}
    if "/index.html" not in files:
        sys.exit(f"Missing {site / 'index.html'}. Build the site first.")

    for name in ("feed.xml", "sitemap.xml"):
        ET.parse(site / name)
    index = json.loads((site / "search.json").read_text(encoding="utf-8"))
    indexed = {unquote(post["url"]) for post in index}
    errors = []
    pages = sorted(path for path in files if path.endswith(".html"))
    for page in pages:
        parser = LinkChecker(page, files)
        parser.feed((site / page[1:]).read_text(encoding="utf-8"))
        parser.close()
        errors.extend(parser.errors)

    posts = sorted((ROOT / "_posts").glob("*.md"))
    for post in posts:
        slug = post.stem.split("-", 3)[-1].strip()
        if f"/posts/{slug}/index.html" not in files:
            errors.append(f"{post.name} missing permalink /posts/{slug}/")
        if f"/posts/{slug}/" not in indexed:
            errors.append(f"{post.name} missing from search index")

    if errors:
        sys.exit("\n".join(errors))
    print(f"Checked local links in {len(pages)} pages and {len(posts)} post permalinks.")


if __name__ == "__main__":
    check(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "_site")
