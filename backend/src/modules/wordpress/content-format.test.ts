import assert from 'node:assert/strict';
import { test } from 'node:test';
import { htmlToText, textToHtml } from './content-format.js';

test('plain text becomes paragraphs, headings, lists and quotes', () => {
  const html = textToHtml('First line\nsame paragraph\n\n## Heading\n\n• one\n\n• two\n\n> quoted\n\nA < B & C');
  assert.equal(
    html,
    '<p>First line<br>same paragraph</p>\n\n<h2>Heading</h2>\n\n<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n\n<blockquote><p>quoted</p></blockquote>\n\n<p>A &lt; B &amp; C</p>',
  );
});

test('HTML from a translation comes back in the editor format', () => {
  const text = htmlToText('<h2>Otsikko</h2><p>Hei <strong>maailma</strong></p><ul><li>yksi</li><li>kaksi</li></ul><blockquote><p>lainaus</p></blockquote>');
  assert.equal(text, '## Otsikko\n\nHei maailma\n\n• yksi\n\n• kaksi\n\n> lainaus');
  assert.equal(textToHtml(text).includes('<ul>\n<li>yksi</li>\n<li>kaksi</li>\n</ul>'), true);
});
