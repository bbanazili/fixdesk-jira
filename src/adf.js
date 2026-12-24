'use strict';
/**
 * Convert Atlassian Document Format (Jira REST v3 rich text) to plain text
 * so the scanner can read descriptions and comments. Pure, no Forge imports.
 */

const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'codeBlock',
  'blockquote',
  'listItem',
  'tableRow',
  'panel',
  'rule',
]);

function adfToText(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join('');
  let out = '';
  if (node.type === 'text' && typeof node.text === 'string') out += node.text;
  if (node.type === 'hardBreak') out += '\n';
  if (node.type === 'inlineCard' && node.attrs && node.attrs.url) out += node.attrs.url;
  if (node.type === 'mention' && node.attrs && node.attrs.text) out += node.attrs.text;
  // link marks can hide a URL with credentials behind harmless text
  if (Array.isArray(node.marks)) {
    for (const mark of node.marks) {
      if (mark.type === 'link' && mark.attrs && mark.attrs.href && mark.attrs.href !== node.text) {
        out += ` ${mark.attrs.href}`;
      }
    }
  }
  if (Array.isArray(node.content)) out += node.content.map(adfToText).join('');
  if (BLOCK_TYPES.has(node.type)) out += '\n';
  if (node.type === 'tableCell' || node.type === 'tableHeader') out += ' \t';
  return out;
}

module.exports = { adfToText };
