import {test,expect} from '@playwright/test';import {openFixture} from './helpers.mjs';

test('Import as Canvases opens legacy 3D workflows and remaps each imported tab independently', async ({ page }) => {
  const viewport = { x: 15, y: 22, scale: .75 };
  const source = { id: 'image', x: 25, y: 50, type: 'image', data: { title: 'Source' } };
  const model = { id: 'model', x: 520, y: 50, type: 'model3d', data: { title: 'Mesh', nodeReferenceBindings: { Source: 'image' } } };
  const fixture = {
    nodes: [{ ...source, canvasId: 'main', data: { title: 'Existing' } }], edges: [], groups: [], viewport,
    canvases: [{ id: 'main', name: 'Existing tab', viewport }], activeCanvasId: 'main'
  };
  const graph = {
    nodes: [source, model], viewport: { x: 121, y: 247, scale: .15 },
    edges: [{ id: 'wire', from: { nodeId: 'image', port: 'imageOut' }, to: { nodeId: 'model', port: 'imageIn' } }],
    groups: [{ id: 'group', x: 0, y: 0, width: 900, height: 650, name: 'Rig', nodeIds: ['image', 'model'] }]
  };
  const { errors } = await openFixture(page, { fixture, uiState: { nodePaletteCollapsed: false } });
  const draft = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('seedance-node-editor-draft-v1')));
  async function importTabs(project, expected) {
    await page.route('**/api/system/open-workflow-file', route => route.fulfill({ json: project }), { times: 1 });
    await page.getByRole('toolbar', { name: 'Project controls' }).getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: /Import as Canvases/ }).click();
    await expect(page.getByRole('tab', { name: expected, exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(async () => {
      const state = await draft();
      return state.canvases.find(tab => tab.id === state.activeCanvasId)?.name;
    }).toBe(expected);
    return draft();
  }
  const first = await importTabs({ name: 'Character', version: 1, graph }, 'Character / Canvas 1');
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveText('15%');
  const imported = first.nodes.filter(n => n.canvasId === first.activeCanvasId);
  const image = imported.find(n => n.type === 'image'), mesh = imported.find(n => n.type === 'model3d');
  expect(image.id).not.toBe(source.id);
  expect(mesh.data.nodeReferenceBindings.Source).toBe(image.id);
  expect(first.edges).toMatchObject([{ from: { nodeId: image.id }, to: { nodeId: mesh.id, port: 'frontImageIn' } }]);
  expect(first.groups).toMatchObject([{ canvasId: first.activeCanvasId, nodeIds: [image.id, mesh.id] }]);
  const second = await importTabs({ name: 'More', version: 2, graph: {
    ...graph, nodes: [{ ...source, canvasId: 'main' }, { ...model, canvasId: 'main' }, { ...source, id: 'extra', canvasId: 'other' }],
    canvases: [{ id: 'main', name: 'Source', viewport }, { id: 'other', name: 'Second', viewport }],
    activeCanvasId: 'other'
  } }, 'More / Second');
  expect(second.canvases).toHaveLength(4);
  expect(new Set(second.nodes.map(n => n.id)).size).toBe(6);
  expect(second.edges).toHaveLength(2);
  expect(second.nodes.find(n => n.id === 'image').data.title).toBe('Existing');
  await page.getByRole('tab', { name: 'Existing tab', exact: true }).click();
  await expect(page.locator('[data-node-card-id="image"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveText('75%');
  expect(errors).toEqual([]);
});

test('a sleeping tab defers storyboard media and an in-flight build finishes on its own canvas', async ({ page }) => {
  const viewport = { x: 0, y: 0, scale: .7 };
  const frameUrl = '/outputs/e2e/sleeping-frame.png';
  const pointers = [];
  page.on('request', request => { if (request.url().includes('sleeping-frame.png')) pointers.push(request.url()); });
  const fixture = {
    canvases: [{ id: 'climb', name: 'The Climb', viewport }, { id: 'board', name: 'Storyboards', viewport: { ...viewport, scale: .5 } }],
    activeCanvasId: 'climb', viewport, edges: [], groups: [],
    nodes: [
      { id: 'notes', canvasId: 'climb', type: 'plainText', x: 0, y: 0, data: { title: 'Notes', text: 'Working edit' } },
      { id: 'sheet', canvasId: 'board', type: 'storyboard', x: 0, y: 0, data: { title: 'Sheet', storyboardFrames: [
        { id: 'f1', number: 1, description: 'Office', resultUrl: frameUrl, exportUrl: frameUrl }
      ] } }
    ]
  };
  const { errors } = await openFixture(page, { fixture });
  const draft = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('seedance-node-editor-draft-v1')));
  // The automatic assembly timer is 750 ms. An inactive storyboard must stay idle.
  await page.waitForTimeout(1000);
  expect(pointers).toHaveLength(0);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let uploading = false;
  await page.route('**/api/node/upload-asset', async route => {
    uploading = true;
    await gate;
    return route.fulfill({ json: { asset: { localUrl: '/outputs/e2e/tab-board.png', fileName: 'tab-board.png', mimeType: 'image/png' } } });
  });
  await page.getByRole('tab', { name: 'Storyboards', exact: true }).click();
  await expect(page.locator('[data-node-card-id="sheet"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveText('50%');
  await expect.poll(() => uploading).toBe(true);
  await page.getByRole('tab', { name: 'The Climb', exact: true }).click();
  release();
  await expect(page.locator('[data-node-card-id="sheet"]')).toHaveCount(0);
  await expect.poll(async () => (await draft()).nodes.find(n => n.id === 'sheet').data.storyboardBoardUrl).toBe('/outputs/e2e/tab-board.png');
  await expect(page.locator('[data-node-card-id="notes"]')).toBeVisible();
  await page.getByRole('tab', { name: 'Storyboards', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveText('50%');
  expect(errors).toEqual([]);
});

test('toolbar New canvas resets the project tabs after the unsaved-work prompt', async ({ page }) => {
  await openFixture(page, { count: 1, uiState: { nodePaletteCollapsed: false } });
  const controls = page.getByRole('toolbar', { name: 'Project controls' });
  const tabs = page.getByRole('tablist', { name: 'Project canvases' });
  const newCanvas = controls.getByRole('button', { name: 'New canvas', exact: true });
  const prompt = page.getByRole('dialog', { name: 'Unsaved workflow' });

  await page.getByRole('button', { name: 'Add canvas', exact: true }).click();
  await expect(tabs.getByRole('tab', { name: 'Canvas 2' })).toHaveAttribute('aria-selected', 'true');
  await newCanvas.click();
  await prompt.getByRole('button', { name: 'Cancel' }).click();
  await expect(tabs.getByRole('tab')).toHaveCount(2);

  await newCanvas.click();
  await prompt.getByRole('button', { name: "Don't Save" }).click();
  await expect(tabs.getByRole('tab')).toHaveCount(1);
  await expect(tabs.getByRole('tab', { name: 'Canvas 1' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-node-card-id]')).toHaveCount(0);
  await newCanvas.click();
  await expect(prompt).toHaveCount(0);
});

test('asset scope lives below drawer actions and hides with the drawer', async ({page}) => {
  const {errors} = await openFixture(page, {count: 4});
  const scope = page.getByRole('combobox', {name: 'Asset scope', exact: true});
  if (!(await scope.count())) await page.getByRole('button', {name: 'Show project outputs', exact: true}).click();
  await expect(scope).toBeVisible();
  const header = page.locator('.output-drawer-header');
  const actions = await header.locator('.output-drawer-actions').boundingBox();
  const bounds = await scope.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(actions.y + actions.height);
  await scope.selectOption('canvas');
  await page.getByRole('button', {name: 'Hide project outputs', exact: true}).click();
  await expect(scope).toHaveCount(0);
  await page.getByRole('button', {name: 'Show project outputs', exact: true}).click();
  await expect(scope).toHaveValue('canvas');
  expect(errors).toEqual([]);
});
test('canvas switching, rename, copy and reload preserve separate graphs',async({page})=>{await page.addInitScript(()=>{if(!sessionStorage.getItem('seedance-node-editor-draft-v1'))sessionStorage.setItem('seedance-node-editor-draft-v1',JSON.stringify({nodes:[{id:'a',type:'plainText',canvasId:'c1',x:10,y:10,data:{title:'Alpha',text:'First canvas'}},{id:'b',type:'plainText',canvasId:'c2',x:10,y:10,data:{title:'Beta',text:'Second canvas'}}],edges:[],groups:[],canvases:[{id:'c1',name:'One',viewport:{x:0,y:0,scale:.8}},{id:'c2',name:'Two',viewport:{x:20,y:20,scale:.7}}],activeCanvasId:'c1',viewport:{x:0,y:0,scale:.8}}))});const {errors}=await openFixture(page,{count:1});await expect(page.locator('[data-node-card-id="a"]')).toBeVisible();await expect(page.locator('[data-node-card-id="b"]')).toHaveCount(0);await page.getByRole('tab',{name:'Two',exact:true}).click();await expect(page.locator('[data-node-card-id="b"]')).toBeVisible();await expect(page.locator('[data-node-card-id="a"]')).toHaveCount(0);await page.getByRole('tab',{name:'Two',exact:true}).dblclick();await page.getByLabel('Canvas name').fill('Finish');await page.getByLabel('Canvas name').press('Enter');await page.getByRole('tab',{name:'Finish',exact:true}).click({button:'right'});await page.getByRole('menuitem',{name:'Duplicate canvas',exact:true}).click();await expect(page.getByRole('tab',{name:'Finish Copy',exact:true})).toBeVisible();await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('seedance-node-editor-draft-v1')).canvases.length)).toBe(3);await page.reload();await page.getByRole('button',{name:'Nodes',exact:true}).click();await expect(page.getByRole('tab',{name:'Finish',exact:true})).toHaveAttribute('aria-selected','true');await page.getByRole('tab',{name:'One',exact:true}).click();await expect(page.locator('[data-node-card-id="a"]')).toBeVisible();expect(errors).toEqual([]);});

test('undo stays on its canvas and preserves edits on another canvas',async({page})=>{await page.addInitScript(()=>{if(!sessionStorage.getItem('seedance-node-editor-draft-v1'))sessionStorage.setItem('seedance-node-editor-draft-v1',JSON.stringify({nodes:[{id:'a',type:'plainText',canvasId:'c1',x:20,y:20,data:{title:'A',text:'A'}},{id:'b',type:'plainText',canvasId:'c2',x:20,y:20,data:{title:'B',text:'B'}}],edges:[],groups:[],canvases:[{id:'c1',name:'One',viewport:{x:0,y:0,scale:.8}},{id:'c2',name:'Two',viewport:{x:0,y:0,scale:.8}}],activeCanvasId:'c1',viewport:{x:0,y:0,scale:.8}}))});await openFixture(page,{count:1});await page.getByRole('button',{name:'Show node palette',exact:true}).click();await page.getByTitle('Add Image',{exact:true}).click();await expect(page.locator('[data-node-card-id]')).toHaveCount(2);await page.getByRole('tab',{name:'Two',exact:true}).click();await page.getByTitle('Add Video',{exact:true}).click();await expect(page.locator('[data-node-card-id]')).toHaveCount(2);await page.getByRole('tab',{name:'One',exact:true}).click();await page.keyboard.press('Control+z');await expect(page.locator('[data-node-card-id]')).toHaveCount(1);await page.getByRole('tab',{name:'Two',exact:true}).click();await expect(page.locator('[data-node-card-id]')).toHaveCount(2);});


test('Canvas Assets shows new generations above older assets', async ({ page }) => {
  const viewport = { x: 20, y: 20, scale: 0.65 };
  const { errors } = await openFixture(page, { fixture: {
    canvases: [{ id: 'main', name: 'Main', viewport }, { id: 'other', name: 'Other', viewport }],
    activeCanvasId: 'main', viewport, groups: [],
    nodes: [
      { id: 'model', canvasId: 'main', type: 'imageModel', x: 20, y: 20, data: {
        model: 'Nano Banana Pro', prompt: 'A local test pattern', batchCount: 1,
        resultUrl: '/outputs/e2e/legacy-newer.png', resultItems: [
          { url: '/outputs/e2e/legacy-older.png', label: 'Older saved image' },
          { url: '/outputs/e2e/legacy-newer.png', label: 'Newer saved image' }
        ]
      } },
      { id: 'viewer', canvasId: 'main', type: 'preview', x: 550, y: 20, data: {} },
      { id: 'video', canvasId: 'main', type: 'videoModel', x: 20, y: 680, data: {
        resultUrl: '/outputs/e2e/old.mp4', resultItems: [{ url: '/outputs/e2e/old.mp4', label: 'Earlier generation',
          previewCompletedAt: Date.UTC(2025, 0, 1) }]
      } },
      { id: 'other-output', canvasId: 'other', type: 'image', x: 20, y: 20, data: { resultUrl: '/outputs/e2e/other.png' } }
    ],
    edges: [{ id: 'wire', from: { nodeId: 'model', port: 'imageOut' }, to: { nodeId: 'viewer', port: 'sourceIn' } }]
  } });
  const scope = page.getByRole('combobox', { name: 'Asset scope', exact: true });
  if (!(await scope.count())) await page.getByRole('button', { name: 'Show project outputs', exact: true }).click();
  await scope.selectOption('canvas');
  const thumbs = page.locator('.project-output-list .project-output-thumb');
  const labels = () => thumbs.evaluateAll(thumbs => thumbs.map(thumb => thumb.title.split('\n')[0]));
  await expect.poll(labels).toEqual(['Earlier generation', 'Newer saved image', 'Older saved image']);
  await page.locator('[data-node-card-id="model"]').getByRole('button', { name: /^Run Image/ }).click();
  await expect.poll(labels).toEqual(['Image 3', 'Earlier generation', 'Newer saved image', 'Older saved image']);
  expect(errors).toEqual([]);
});
