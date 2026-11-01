# Custom ESLint rule: `enforce-fixture-setup`

Require every E2E spec to have a sibling `fixture.yml` and flag straightforward runtime setup that should be reviewed for migration to that fixture.

## What the rule checks

For files whose name matches `*.spec.ts`, `*.spec.js`, or their JSX/module variants, the rule checks that `fixture.yml` exists in the same directory as the spec.

```text
e2e/spender/add_expense/
├── add-expense.spec.ts
└── fixture.yml
```

It also reports a runtime setup call when all of these conditions are met:

- the service class is imported from `common/setup` and its imported name ends in `Service`;
- the service instance was created with `Service.init(...)` or `new Service(...)`, including variables aliased from that instance;
- the method follows a common setup-mutation convention: `create*`, `bulkCreate*`, `update*`, `change*`, or `enroll*`;
- every argument is a static literal, array, or object without spreads or variable references;
- the return value is unused.

Methods containing `FromFixture` are excluded because they already represent fixture-backed setup.

This is convention-based rather than a catalog of exact service and method names. Renaming `createCategory` to `createExpenseCategory`, for example, remains covered. A rename that abandons the `*Service` or mutation-prefix conventions is intentionally outside the rule.

## Why the rule is conservative

Whether a setup call can move to `fixture.yml` depends on more than its name. Runtime creation can be intentional when:

- the returned resource or ID is used by later test steps;
- resource creation is the behavior under test;
- the fixture does not support the required resource or state;
- values are dynamic or depend on earlier setup;
- adding the resource to a shared fixture would change sibling-test counts, ordering, totals, or behavior.

The unused-result and static-argument checks automatically exclude the first and fourth kinds of code in most cases. When a reported call must remain at runtime, use the standard ESLint suppression syntax and state the reason:

```ts
// eslint-disable-next-line @fyle/enforce-fixture-setup -- policy creation is the behavior under test
await policyService.createPolicy('Policy created by this test');
```

## Incorrect

Missing fixture:

```text
e2e/spender/add_expense/
└── add-expense.spec.ts
```

Straightforward runtime setup:

```ts
import { CategoriesService } from '../../../common/setup/categories.service';

const categoriesService = await CategoriesService.init(account);
await categoriesService.createCategory('Food');
```

## Correct

```text
e2e/spender/add_expense/
├── add-expense.spec.ts
└── fixture.yml
```

```yaml
categories:
  - name: Food
```

Calls that need their result or dynamic input are not reported:

```ts
const category = await categoriesService.createCategory('Food');
await categoriesService.createCategory(data.categoryName);
```

## Usage

```js
import fyleCore from '@fyle/eslint-plugin';

export default [
  {
    files: ['e2e/**/*.ts'],
    plugins: {
      '@fyle': fyleCore,
    },
    rules: {
      '@fyle/enforce-fixture-setup': 'error',
    },
  },
];
```

The rule checks the filesystem while linting a spec. If a lint processor filters unchanged TypeScript files, add a separate full-repository CI check so deleting only a `fixture.yml` cannot bypass the rule.
