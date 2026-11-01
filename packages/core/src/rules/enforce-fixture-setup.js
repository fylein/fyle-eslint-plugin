import fs from 'node:fs';
import path from 'node:path';
import { ESLintUtils } from '@typescript-eslint/utils';

const createRule = ESLintUtils.RuleCreator(
  () => 'https://github.com/fylein/fyle-eslint-plugin/blob/main/packages/docs/rules/enforce-fixture-setup.md',
);

const RULE_NAME = 'enforce-fixture-setup';
const FIXTURE_FILE_NAME = 'fixture.yml';
const SPEC_FILE_PATTERN = /\.spec\.[cm]?[jt]sx?$/u;
const SETUP_SERVICE_NAME_PATTERN = /Service$/u;
const SETUP_MUTATION_METHOD_PATTERN = /^(?:bulkCreate|create|update|change|enroll)(?:[A-Z].*)?$/u;

function isCommonSetupImport(importSource) {
  const normalizedSource = importSource.replaceAll('\\', '/');
  return /(?:^|\/)common\/setup(?:\/|$)/u.test(normalizedSource);
}

function unwrapExpression(node) {
  let current = node;

  while (current) {
    if (current.type === 'AwaitExpression') {
      current = current.argument;
      continue;
    }

    if (
      current.type === 'ChainExpression' ||
      current.type === 'TSAsExpression' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSTypeAssertion'
    ) {
      current = current.expression;
      continue;
    }

    break;
  }

  return current;
}

function isStaticValue(node) {
  const value = unwrapExpression(node);
  if (!value) {
    return false;
  }

  if (value.type === 'Literal') {
    return true;
  }

  if (value.type === 'TemplateLiteral') {
    return value.expressions.length === 0;
  }

  if (value.type === 'UnaryExpression') {
    return ['+', '-', '!', '~'].includes(value.operator) && isStaticValue(value.argument);
  }

  if (value.type === 'ArrayExpression') {
    return value.elements.every(
      (element) => element !== null && element.type !== 'SpreadElement' && isStaticValue(element),
    );
  }

  if (value.type === 'ObjectExpression') {
    return value.properties.every(
      (property) =>
        property.type === 'Property' &&
        property.kind === 'init' &&
        !property.computed &&
        !property.method &&
        isStaticValue(property.value),
    );
  }

  return false;
}

function getUnusedExpressionStatement(node) {
  let current = node;

  while (
    current.parent &&
    (current.parent.type === 'AwaitExpression' ||
      current.parent.type === 'ChainExpression' ||
      current.parent.type === 'TSAsExpression' ||
      current.parent.type === 'TSNonNullExpression' ||
      current.parent.type === 'TSSatisfiesExpression' ||
      current.parent.type === 'TSTypeAssertion')
  ) {
    current = current.parent;
  }

  return current.parent?.type === 'ExpressionStatement' ? current.parent : null;
}

function isSetupMutationMethod(methodName) {
  return SETUP_MUTATION_METHOD_PATTERN.test(methodName) && !methodName.includes('FromFixture');
}

export default createRule({
  name: RULE_NAME,
  meta: {
    type: 'problem',
    docs: {
      description: 'Require fixture.yml for E2E specs and flag straightforward runtime setup by convention',
    },
    schema: [],
    messages: {
      missingFixture:
        'E2E spec "{{specFile}}" must have a sibling {{fixtureFile}}. Fixtures are resolved from the spec directory.',
      useFixture:
        '{{serviceName}}.{{methodName}}() looks like static runtime setup and its result is unused. Move it to fixture.yml when supported, or use a standard ESLint disable comment with a reason when runtime setup is intentional.',
    },
  },
  defaultOptions: [],
  create(context) {
    const filename = context.getFilename();
    if (filename === '<input>' || filename === '<text>' || !SPEC_FILE_PATTERN.test(filename)) {
      return {};
    }

    const importedServiceClasses = new Map();
    const serviceInstances = new Map();

    function getServiceFromInitializer(initializer) {
      const expression = unwrapExpression(initializer);
      if (!expression) {
        return null;
      }

      if (expression.type === 'Identifier') {
        return serviceInstances.get(expression.name) ?? null;
      }

      if (expression.type === 'NewExpression' && expression.callee.type === 'Identifier') {
        return importedServiceClasses.get(expression.callee.name) ?? null;
      }

      if (
        expression.type === 'CallExpression' &&
        expression.callee.type === 'MemberExpression' &&
        !expression.callee.computed &&
        expression.callee.object.type === 'Identifier' &&
        expression.callee.property.type === 'Identifier' &&
        expression.callee.property.name === 'init'
      ) {
        return importedServiceClasses.get(expression.callee.object.name) ?? null;
      }

      return null;
    }

    function trackServiceInstance(target, initializer) {
      if (target.type !== 'Identifier') {
        return;
      }

      const serviceName = getServiceFromInitializer(initializer);
      if (serviceName) {
        serviceInstances.set(target.name, serviceName);
      }
    }

    return {
      Program(node) {
        const fixturePath = path.join(path.dirname(filename), FIXTURE_FILE_NAME);
        if (!fs.existsSync(fixturePath)) {
          context.report({
            node,
            messageId: 'missingFixture',
            data: {
              specFile: path.basename(filename),
              fixtureFile: FIXTURE_FILE_NAME,
            },
          });
        }
      },

      ImportDeclaration(node) {
        if (typeof node.source.value !== 'string' || !isCommonSetupImport(node.source.value)) {
          return;
        }

        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier' || specifier.imported.type !== 'Identifier') {
            continue;
          }

          const serviceName = specifier.imported.name;
          if (SETUP_SERVICE_NAME_PATTERN.test(serviceName)) {
            importedServiceClasses.set(specifier.local.name, serviceName);
          }
        }
      },

      VariableDeclarator(node) {
        if (node.init) {
          trackServiceInstance(node.id, node.init);
        }
      },

      AssignmentExpression(node) {
        trackServiceInstance(node.left, node.right);
      },

      CallExpression(node) {
        if (
          node.callee.type !== 'MemberExpression' ||
          node.callee.computed ||
          node.callee.object.type !== 'Identifier' ||
          node.callee.property.type !== 'Identifier'
        ) {
          return;
        }

        const serviceName = serviceInstances.get(node.callee.object.name);
        if (!serviceName) {
          return;
        }

        const methodName = node.callee.property.name;
        if (!isSetupMutationMethod(methodName)) {
          return;
        }

        const statement = getUnusedExpressionStatement(node);
        if (!statement || !node.arguments.every(isStaticValue)) {
          return;
        }

        context.report({
          node,
          messageId: 'useFixture',
          data: {
            serviceName,
            methodName,
          },
        });
      },
    };
  },
});
