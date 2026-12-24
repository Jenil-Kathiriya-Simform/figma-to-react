// Local ESLint rules that enforce the figma-to-react code standards.
//   no-hardcoded-design-values: no arbitrary Tailwind colors, spacing or font sizes, no raw color literals
//   no-inline-style: inline `style` needs an explicit, reasoned eslint-disable
//   source-id-literal: `data-source-id` must be a plain string literal (stripped in production)

const ARBITRARY_COLOR =
  /(?:^|[\s:!])-?[a-z][a-z0-9-]*-\[(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\()/i;
const ARBITRARY_SPACING =
  /(?:^|[\s:!])-?(?:p[trblxyse]?|m[trblxyse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|top|right|bottom|left|start|end|scroll-[mp][trblxyse]?)-\[(?!var\()/;
const ARBITRARY_TYPE =
  /(?:^|[\s:!])(?:text-\[[\d.]|leading-\[(?!var\()|tracking-\[(?!var\()|font-\[\d)/;
const RAW_COLOR = /^\s*(?:#[0-9a-f]{3}(?:[0-9a-f]{1,5})?|(?:rgba?|hsla?|oklch)\([^)]*\))\s*$/i;

function checkText(context, node, text) {
  if (ARBITRARY_COLOR.test(text)) context.report({ node, messageId: 'color' });
  if (ARBITRARY_SPACING.test(text)) context.report({ node, messageId: 'spacing' });
  if (ARBITRARY_TYPE.test(text)) context.report({ node, messageId: 'type' });
  if (RAW_COLOR.test(text)) context.report({ node, messageId: 'rawColor' });
}

const noHardcodedDesignValues = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow hardcoded colors, spacing and font sizes; use design tokens' },
    schema: [],
    messages: {
      color:
        'Arbitrary color value. Use a color token utility (e.g. bg-primary) from src/styles/tokens.css.',
      spacing:
        'Arbitrary spacing value. Use a spacing token or the spacing scale; add a token if the design needs one.',
      type: 'Arbitrary font size, line height or letter spacing. Use a typography token.',
      rawColor: 'Raw color literal. Reference a token (var(--color-*)) instead.',
    },
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === 'string') checkText(context, node, node.value);
      },
      TemplateElement(node) {
        checkText(context, node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

const noInlineStyle = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Disallow inline style props unless explicitly justified' },
    schema: [],
    messages: {
      inline:
        'Avoid inline styles; use Tailwind utilities with tokens. If unavoidable (e.g. a runtime-computed value), add "// eslint-disable-next-line local/no-inline-style -- <reason>".',
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier' && node.name.name === 'style') {
          context.report({ node, messageId: 'inline' });
        }
      },
    };
  },
};

const sourceIdLiteral = {
  meta: {
    type: 'problem',
    docs: { description: 'Require data-source-id values to be plain string literals' },
    schema: [],
    messages: {
      literal: 'data-source-id must be a plain string literal so production builds can strip it.',
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'data-source-id') return;
        const { value } = node;
        const isLiteral =
          value?.type === 'Literal' ||
          (value?.type === 'JSXExpressionContainer' &&
            value.expression.type === 'Literal' &&
            typeof value.expression.value === 'string');
        if (!isLiteral) context.report({ node, messageId: 'literal' });
      },
    };
  },
};

export default {
  meta: { name: 'local' },
  rules: {
    'no-hardcoded-design-values': noHardcodedDesignValues,
    'no-inline-style': noInlineStyle,
    'source-id-literal': sourceIdLiteral,
  },
};
