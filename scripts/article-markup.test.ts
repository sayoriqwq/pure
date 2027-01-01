import { expect, test } from "vitest";
import { articleMarkup } from "../src/article-markup";

test("spoilers keep escaped text and work alongside deletion and other inline text", () => {
  const text = "<p>读到<del>这里</del>，||A &amp; B||，还有||&lt;甲&gt;||。</p>";
  expect(articleMarkup(text)).toBe(
    '<p>读到<del>这里</del>，<span class="spoiler">A &amp; B</span>，还有<span class="spoiler">&lt;甲&gt;</span>。</p>',
  );
});

test("syntax examples, incomplete delimiters, attributes and links remain literal", () => {
  const html = [
    "<p>||未完</p><p>a || b || c</p><p>||||</p><p>|| ||</p>",
    "<pre><code>||代码||</code></pre><p><code>||代码||</code></p>",
    '<p><a href="/x" title="||标题||">||链接||</a></p>',
    "<h2>||标题||</h2><table><tr><td>||表格||</td></tr></table>",
    "<details><summary>||折叠||</summary></details>",
    "<p>||跨过<em>别的</em>标签||</p>",
  ].join("");
  expect(articleMarkup(html)).toBe(html);
});

test("only standalone article images gain full-size links, retaining their attributes", () => {
  const photo =
    '<img loading="lazy" src="https://img.example/a.webp?x=1&amp;y=2" alt="风" width="160" height="200">';
  const source = "<p>  " + photo + "  </p>";
  const html = articleMarkup(source);
  expect(html).toContain('data-photo="portrait"');
  expect(html).toContain('href="https://img.example/a.webp?x=1&amp;y=2"');
  expect(html).toContain("--width:160px;--aspect:0.8");
  expect(html).toContain(photo + "</a>");
  expect(articleMarkup('<p><img src="/unknown.jpg"></p>')).toContain('data-photo="auto"');
  for (const untouched of [
    '<p><a href="/elsewhere">' + photo + "</a></p>",
    "<p>句中" + photo + "的配图</p>",
    "<p>" + photo + photo + "</p>",
    '<p><img src="data:image/png;base64,abc"></p>',
  ])
    expect(articleMarkup(untouched)).toBe(untouched);
});
