// Run against a built sibling desktop checkout. No personal profile or live runtime is used.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');

const appRoot = path.resolve(process.argv[2] || path.join(__dirname, '../../otterdesk-desktop-app'));
const siteRoot = path.resolve(__dirname, '..');
const requireApp = createRequire(path.join(appRoot, 'package.json'));
const { _electron: electron, expect } = requireApp('@playwright/test');
const demoBlueprint = 'finance_portfolio_crash_stress_lab';
const demoAnswer = 'AAPL, MSFT, NVDA';

async function main() {
  await fs.access(path.join(appRoot, 'dist/index.html'));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'otterdesk-docs-'));
  const output = path.join(siteRoot, 'public/images/app');
  let app;
  try {
    const mockDir = path.join(profile, 'mockup');
    const blueprintDir = path.join(profile, 'blueprints');
    await fs.cp(path.join(appRoot, 'mockup'), mockDir, { recursive: true });
    await fs.mkdir(blueprintDir);
    await fs.writeFile(path.join(blueprintDir, 'index.json'), '[]');
    await fs.mkdir(output, { recursive: true });

    // Make the app's existing sample catalog useful for instructional screenshots.
    const catalogFile = path.join(mockDir, 'blueprints.json');
    const catalog = JSON.parse(await fs.readFile(catalogFile, 'utf8'));
    for (const blueprint of catalog.blueprints) {
      // Setup in Chat reads the package folder, which mock mode keeps beside its fixtures.
      await fs.mkdir(path.join(mockDir, blueprint.path || blueprint.id), { recursive: true });
      blueprint.description = blueprint.summary;
      blueprint.product = {
        agent_role: blueprint.tagline,
        input: (blueprint.config_fields || []).filter((field) => field.required).map((field) => field.label).join(', '),
        output: blueprint.summary,
        how_it_works: 'Uses the configured inputs to complete its mission. Review its activity and evidence before deciding what to do next.',
      };
    }
    await fs.writeFile(catalogFile, JSON.stringify(catalog));

    // Provide a deterministic guided setup answer and sample Performance history.
    const fixturePath = path.join(profile, 'documentation-fixture.cjs');
    await fs.writeFile(fixturePath, `
      const assistants = require(${JSON.stringify(path.join(appRoot, 'src/main/services/conversation-assistant.js'))});
      const createAssistant = assistants.createMockConversationAssistantService;
      assistants.createMockConversationAssistantService = (...args) => {
        const service = createAssistant(...args);
        return { ...service, async setup(input) {
          if (input.workerId === ${JSON.stringify(demoBlueprint)} &&
              input.context.pendingQuestion?.key === 'portfolio_symbols' &&
              input.message === ${JSON.stringify(demoAnswer)}) {
            return {
              text: 'I’ll use those symbols for the sample run.',
              safeMessage: input.message,
              values: { portfolio_symbols: input.message }
            };
          }
          return service.setup(input);
        }};
      };
      const mocks = require(${JSON.stringify(path.join(appRoot, 'mockup/worker-blueprints.js'))});
      const create = mocks.createMockWorkerBlueprintService;
      mocks.createMockWorkerBlueprintService = (options) => {
        const service = create(options);
        return { ...service, async getWorkerAnalysis(id) {
          const result = await service.getWorkerAnalysis(id);
          return { ...result,
            runs: { total: 12, successful: 10, failed: 1, cancelled: 0, running: 1, paused: 0, other: 0, success_rate: 10 / 11 },
            running_time: { total_ms: 7200000, measured_runs: 12, total_runs: 12, complete: true },
            tokens: { input_tokens: 48000, output_tokens: 12000, total_tokens: 60000, estimated_tokens: 0, measured_runs: 12, total_runs: 12, complete: true }
          };
        }};
      };
    `);

    const env = {
      ...process.env,
      NODE_ENV: 'test',
      OTTERDESK_MOCK_DATA: '1',
      OTTERDESK_MOCK_DATA_DIR: mockDir,
      OTTERDESK_DISABLE_MIRROR_NEURON_AUTO_INSTALL: '1',
      OTTERDESK_TEST_USER_DATA_DIR: profile,
      OTTERDESK_LOG_DIR: path.join(profile, 'logs'),
      MN_BLUEPRINT_SOURCE: 'local',
      MN_BLUEPRINT_LOCAL: blueprintDir,
      MN_WORKSPACE_ROOT: path.join(profile, 'runtime'),
      MN_HOME: path.join(profile, '.mn'),
    };
    delete env.ELECTRON_RUN_AS_NODE;
    app = await electron.launch({
      args: [
        '-r', path.join(appRoot, 'test/e2e/fixtures/disconnected-network.cjs'),
        '-r', fixturePath,
        '.',
      ],
      cwd: appRoot,
      env,
      timeout: 30000,
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(8000);
    await page.waitForLoadState('domcontentloaded');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 960));
    const shot = async (name) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(output, `${name}.png`), animations: 'disabled', scale: 'css' });
      console.log(`Captured ${name}.png`);
    };
    const worker = 'Portfolio Crash Stress Lab';
    const button = (name) => page.getByRole('button', { name, exact: true });
    // Notices sit over the controls being documented.
    const dismissNotices = async () => {
      const dismiss = page.getByRole('button', { name: /^Dismiss / });
      while (await dismiss.count()) await dismiss.first().click();
    };

    await expect(page.getByText('Hire a co-worker to get started.', { exact: true })).toBeVisible();
    await button('No thanks').click();
    await button('Hire a co-worker').first().click();
    await expect(page.getByPlaceholder('Search co-workers')).toBeVisible();
    await expect(button(`Hire ${worker}`)).toBeVisible();
    await shot('hire-catalog');
    await button('Help').click();
    await expect(page.getByPlaceholder('Ask how to do something')).toBeVisible();
    await shot('help');
    await button('Close help').click();
    await button('Create a co-worker').click();
    await expect(button('Copy prompt')).toBeVisible();
    await shot('create-co-worker');
    await button('Hire a co-worker').first().click();
    await button(`Hire ${worker}`).click();
    const openChat = button(`Open Chat with ${worker}`);
    await expect(openChat).toBeVisible({ timeout: 8000 });
    await openChat.click();
    const answer = page.getByPlaceholder('Reply to the setup question…', { exact: true });
    await expect(answer).toBeVisible();
    await dismissNotices();
    await answer.fill(demoAnswer);
    await shot('chat-setup');
    await answer.press('Enter');
    await expect(button(`Pause ${worker}`)).toBeVisible({ timeout: 8000 });
    await button(`View details for ${worker}`).click();
    await page.getByRole('tab', { name: 'Status', exact: true }).click();
    await expect(page.getByText('Intake evidence', { exact: true }).first()).toBeVisible();
    await dismissNotices();
    await shot('status');
    await button('Graph').click();
    await expect(page.getByRole('list', { name: 'Workflow stages', exact: true })).toBeVisible();
    await shot('status-graph');
    await page.getByRole('tab', { name: 'Configure', exact: true }).click();
    await expect(page.getByText('Saved changes apply to the next run.', { exact: true })).toBeVisible();
    await shot('configure');
    await page.getByRole('tab', { name: 'Shifts', exact: true }).click();
    await expect(button(`Edit schedule ${worker}`)).toBeVisible();
    await shot('shifts');
    await button('My Team').first().click();
    await expect(page.getByRole('article', { name: `${worker} performance`, exact: true })).toContainText('Total runs');
    await shot('my-team');
    await page.getByRole('button', { name: `Open conversation with ${worker}` }).first().click();
    await page.getByRole('textbox', { name: 'Ask this co-worker', exact: true }).fill('What are you responsible for?');
    await button(`Send message to ${worker}`).click();
    await expect(page.getByRole('log', { name: 'Conversation messages', exact: true }).getByText(/What I can confirm|A deterministic mock result is ready for review/)).toBeVisible({ timeout: 8000 });
    await dismissNotices();
    await shot('chat');
    await button('Settings').click();
    await page.getByRole('radio', { name: 'Light', exact: true }).click();
    // Released apps have no Developer section, so leave it out of the guide.
    const developer = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Developer', exact: true }) });
    await developer.evaluate((section) => { section.style.display = 'none'; });
    await shot('settings');
    await page.getByText('Backup and restore', { exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Co-worker to back up', exact: true })).toContainText(worker);
    await button('Restore and start from ZIP').scrollIntoViewIfNeeded();
    await shot('backup-and-restore');
    await page.getByRole('tab', { name: 'Resources', exact: true }).click();
    await expect(page.getByText('CPU capacity', { exact: true })).toBeVisible();
    await shot('resources');
    await page.getByRole('switch', { name: 'Access from anywhere with Tailscale', exact: true }).click();
    const tailscaleAddress = page.getByText('Tailscale address', { exact: true });
    await expect(tailscaleAddress).toBeVisible();
    await tailscaleAddress.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await shot('tailscale');
    let commit = 'unavailable';
    let dirty = null;
    try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: appRoot, encoding: 'utf8' }).trim(); dirty = Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: appRoot, encoding: 'utf8' }).trim()); } catch { /* Source archives need no Git. */ }
    await fs.writeFile(path.join(output, 'capture.json'), JSON.stringify({
      capturedAt: new Date().toISOString(),
      desktopCommit: commit,
      desktopDirty: dirty,
      desktopVersion: requireApp('./package.json').version,
      platform: process.platform,
      window: { width: 1440, height: 960 },
      data: 'Isolated mock-data mode with sample catalog metadata and performance history. No live runtime, personal documents, or real credentials.',
    }, null, 2) + '\n');
  } catch (error) {
    // Show what the app displayed when an expected control was missing.
    const failure = path.join(os.tmpdir(), 'otterdesk-docs-failure.png');
    const page = app?.windows()[0];
    if (page) await page.screenshot({ path: failure }).then(() => console.error(`Saved ${failure}`), () => {});
    const logs = path.join(profile, 'logs');
    for (const file of await fs.readdir(logs).catch(() => [])) {
      const lines = (await fs.readFile(path.join(logs, file), 'utf8')).split('\n');
      console.error(lines.filter((line) => /"level":"error"|ipc\.error/.test(line)).slice(-3).join('\n'));
    }
    throw error;
  } finally {
    if (app) await app.close();
    await fs.rm(profile, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
