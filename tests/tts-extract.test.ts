// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { extractBlocks, withLeadingTitle } from '../src/lib/tts/extract.ts';
import { decodeEntities } from '../src/lib/tts/text.ts';

function parseHtml(html) {
  const root = { nodeType: 1, nodeName: '#root', childNodes: [] };
  const stack = [root];
  const pushText = (text) => {
    if (!text) return;
    stack[stack.length - 1].childNodes.push({
      nodeType: 3,
      nodeName: '#text',
      data: decodeEntities(text),
    });
  };
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      pushText(html.slice(i));
      break;
    }
    if (lt > i) pushText(html.slice(i, lt));
    const gt = html.indexOf('>', lt);
    if (gt === -1) break;
    const tag = html.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (tag.startsWith('/')) {
      stack.pop();
      continue;
    }
    const name = tag.split(/[\s/]/)[0].toUpperCase();
    const selfClosing = tag.endsWith('/') || name === 'BR' || name === 'IMG';
    const el = { nodeType: 1, nodeName: name, childNodes: [] };
    stack[stack.length - 1].childNodes.push(el);
    if (!selfClosing) stack.push(el);
  }
  return root;
}

const texts = (html) => extractBlocks(parseHtml(html)).map((b) => b.text);

test('block elements produce one block each', () => {
  assert.deepEqual(texts('<p>One</p><p>Two</p><h2>Heading</h2>'), ['One', 'Two', 'Heading']);
});

test('double <br> separates paragraphs, single <br> is a soft break', () => {
  assert.deepEqual(texts('First<br /><br />\nSecond<br />line'), ['First', 'Second line']);
  assert.deepEqual(texts('A<br><br><br>B'), ['A', 'B']);
});

test('inline markup is flattened without changing words', () => {
  assert.deepEqual(texts('<b>My</b> child, <i><font color=blue>come</font></i> now'), [
    'My child, come now',
  ]);
  assert.deepEqual(texts('<b>un</b>believable'), ['unbelievable']);
});

test('"Sign of the Cross" headings are skipped while their prayer is kept', () => {
  assert.deepEqual(
    texts(
      '<h3>Sign of the Cross</h3><p>In the name of the Father, and of the Son, and of the Holy Spirit. Amen.</p>'
    ),
    ['In the name of the Father, and of the Son, and of the Holy Spirit. Amen.']
  );
});

test('skipped elements are ignored', () => {
  assert.deepEqual(
    texts(
      '<p>Before</p><figure><img src="x.png"><figcaption>Caption</figcaption></figure><p>After</p><nav>Menu</nav>'
    ),
    ['Before', 'After']
  );
});

test('lists produce one block per item', () => {
  assert.deepEqual(texts('<ul><li>One</li><li>Two <b>bold</b></li></ul>'), ['One', 'Two bold']);
});

test('table rows join cells with commas', () => {
  assert.deepEqual(
    texts('<table><tr><th>Name</th><th>Value</th></tr><tr><td>A</td><td>B</td></tr></table>'),
    ['Name, Value', 'A, B']
  );
});

test('empty blocks are dropped and ranges point at text nodes', () => {
  const blocks = extractBlocks(parseHtml('<p>  </p><p>Hello <b>world</b></p><p>&nbsp;</p>'));
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].index, 0);
  assert.equal(blocks[0].text, 'Hello world');
  assert.equal(blocks[0].ranges.length, 2);
  assert.equal(blocks[0].ranges[0].node.data, 'Hello ');
  assert.equal(blocks[0].ranges[1].node.data, 'world');
});

test('multiple roots (title + article) are extracted in order', () => {
  const h1 = parseHtml('<h1>Title</h1>').childNodes[0];
  const article = parseHtml('<p>Body</p>').childNodes[0];
  assert.deepEqual(
    extractBlocks([h1, article]).map((b) => b.text),
    ['Title', 'Body']
  );
});

test('withLeadingTitle attaches the title to the first block as a lead', () => {
  const blocks = extractBlocks(parseHtml('<p>Body one.</p><p>Body two.</p>'));
  const titled = withLeadingTitle(blocks, 'My Title');
  assert.equal(titled.length, 2);
  assert.equal(titled[0].lead, 'My Title.');
  assert.equal(titled[0].text, 'Body one.');
  assert.equal(titled[1].lead, undefined);
  assert.equal(titled[1].index, 1);
  assert.equal(titled[0].ranges.length, blocks[0].ranges.length);
});

test('withLeadingTitle keeps existing punctuation and drops empty titles', () => {
  const blocks = extractBlocks(parseHtml('<p>Body.</p>'));
  assert.equal(withLeadingTitle(blocks, 'Why?')[0].lead, 'Why?');
  assert.equal(withLeadingTitle(blocks, '“Quoted”')[0].lead, '"Quoted".');
  const untitled = withLeadingTitle(blocks, '   ');
  assert.equal(untitled[0].lead, undefined);
  assert.equal(untitled[0].text, 'Body.');
});

test('withLeadingTitle yields a title-only block when the page has no body', () => {
  const titled = withLeadingTitle([], 'Only Title');
  assert.equal(titled.length, 1);
  assert.equal(titled[0].lead, 'Only Title.');
  assert.equal(titled[0].text, '');
  assert.deepEqual(titled[0].ranges, []);
});

test('corpus sweep: every message page extracts to non-empty, clean blocks', () => {
  const messages = JSON.parse(
    readFileSync(path.join(process.cwd(), 'data', 'messages.json'), 'utf8')
  );
  const pages = [messages.intro];
  for (const section of messages.sections) {
    for (const group of section.groups) {
      for (const page of group.pages) pages.push(page);
    }
  }
  let totalBlocks = 0;
  let maxBlocks = 0;
  for (const page of pages) {
    const blocks = extractBlocks(parseHtml(page.bodyHtml));
    assert.ok(blocks.length >= 1, page.slug);
    for (const block of blocks) {
      assert.ok(block.text.length > 0, page.slug);
      assert.ok(!block.text.includes('<'), `${page.slug}: tag leaked into block`);
      assert.ok(!block.text.includes('&nbsp;'), `${page.slug}: entity leaked into block`);
      assert.equal(block.ranges.length > 0, true, page.slug);
    }
    totalBlocks += blocks.length;
    maxBlocks = Math.max(maxBlocks, blocks.length);
  }
  assert.equal(pages.length, 1510);
  assert.ok(totalBlocks > 15000, `expected many blocks, got ${totalBlocks}`);
  assert.ok(maxBlocks > 20, `expected a multi-paragraph page, max ${maxBlocks}`);
});
