import path from 'node:path';
import { RuleTester } from '@typescript-eslint/rule-tester';
import tsParser from '@typescript-eslint/parser';
import rule from '../rules/enforce-fixture-setup.js';

const testDirectory = path.resolve(process.cwd(), 'src', 'tests');
const withFixtureFilename = path.join(
  testDirectory,
  'fixtures',
  'fixture-setup',
  'with-fixture',
  'fixture-backed.spec.ts',
);
const withoutFixtureFilename = path.join(
  testDirectory,
  'fixtures',
  'fixture-setup',
  'without-fixture',
  'missing-fixture.spec.ts',
);

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: {
      ecmaVersion: 2020,
      sourceType: 'module',
    },
  },
});

ruleTester.run('enforce-fixture-setup', rule, {
  valid: [
    {
      filename: withFixtureFilename,
      code: `
        import { test } from '../../../../common/fixtures';

        test('uses its fixture', async ({ page }) => {
          await page.goto('/');
        });
      `,
    },
    {
      filename: withFixtureFilename,
      code: `
        import { PolicyService } from '../../../../common/setup/policy-service';

        async function setup(account, data) {
          const policyService = await PolicyService.init(account);
          const policy = await policyService.createPolicy('Policy whose id is needed');
          await policyService.createPolicy(data.dynamicPolicyName);
          return policy.id;
        }
      `,
    },
    {
      filename: withFixtureFilename,
      code: `
        import { ExpensesService } from '../../../../common/setup/expenses-service';

        async function setup(account) {
          const expensesService = await ExpensesService.init(account);
          await expensesService.createExpensesFromFixture({ count: 2 });
          await expensesService.getExpenses();
        }
      `,
    },
    {
      filename: withFixtureFilename,
      code: `
        import { PolicyService } from '../../../../common/setup/policy-service';

        async function testPolicyCreation(account) {
          const policyService = await PolicyService.init(account);
          // eslint-disable-next-line @rule-tester/enforce-fixture-setup -- policy creation is the behavior under test
          await policyService.createPolicy('Policy created by this test');
        }
      `,
    },
    {
      filename: withFixtureFilename,
      code: `
        import { PolicyService } from '../../../../services/policy-service';

        async function setup(account) {
          const policyService = await PolicyService.init(account);
          await policyService.createPolicy('Not a common/setup service');
        }
      `,
    },
    {
      filename: path.join(testDirectory, 'ordinary-file.ts'),
      code: `export const value = 1;`,
    },
  ],
  invalid: [
    {
      filename: withoutFixtureFilename,
      code: `
        import { test } from '../../../../common/fixtures';

        test('has no fixture', async () => {});
      `,
      errors: [{ messageId: 'missingFixture' }],
    },
    {
      filename: withFixtureFilename,
      code: `
        import { FutureSetupService as Setup } from '../../../../common/setup/future-setup';

        async function setup(account) {
          const service = await Setup.init(account);
          const alias = service;

          await alias.createRenamedResource('value');
          await alias.bulkCreateResources(2, ['one', 'two']);
          await alias.updateSettings({ enabled: true });
          await alias.changePlan('business');
          await alias.enrollCard('4111111111111111');
        }
      `,
      errors: [
        {
          messageId: 'useFixture',
          data: { serviceName: 'FutureSetupService', methodName: 'createRenamedResource' },
        },
        {
          messageId: 'useFixture',
          data: { serviceName: 'FutureSetupService', methodName: 'bulkCreateResources' },
        },
        {
          messageId: 'useFixture',
          data: { serviceName: 'FutureSetupService', methodName: 'updateSettings' },
        },
        {
          messageId: 'useFixture',
          data: { serviceName: 'FutureSetupService', methodName: 'changePlan' },
        },
        {
          messageId: 'useFixture',
          data: { serviceName: 'FutureSetupService', methodName: 'enrollCard' },
        },
      ],
    },
    {
      filename: withFixtureFilename,
      code: `
        import { ReportsService as ReportSetup } from '../../../../common/setup/reports-service';

        let alias;

        async function setup(account) {
          const reportsService = new ReportSetup(account);
          alias = reportsService;
          await alias.createReports({
            count: 2,
            states: ['submitted', 'approved'],
            options: { notify: false },
          });
        }
      `,
      errors: [
        {
          messageId: 'useFixture',
          data: { serviceName: 'ReportsService', methodName: 'createReports' },
        },
      ],
    },
    {
      filename: withoutFixtureFilename,
      code: `
        import { CostCentersService } from '../../../../common/setup/cost-centers.service';

        async function setup(account) {
          const costCentersService = await CostCentersService.init(account);
          await costCentersService.createCostCenter('Sales');
        }
      `,
      errors: [
        { messageId: 'missingFixture' },
        {
          messageId: 'useFixture',
          data: { serviceName: 'CostCentersService', methodName: 'createCostCenter' },
        },
      ],
    },
  ],
});
