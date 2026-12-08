import { useBriefStore } from '@/store/useBriefStore';
import { mergeAndVerifyBrief } from '../mergeAndVerify';
import * as mergeAndVerifyModule from '../mergeAndVerify';

describe('useBriefStore synchronization & Zero Silent Assumptions', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    const brief = mergeAndVerifyBrief({
      rawText: 'We need an e-commerce website to view our menu and make it modern ASAP.',
    });
    useBriefStore.setState({
      rawText: brief.rawText,
      currentBrief: brief,
      history: [brief],
      vagueTermTemplates: [],
      selectedVagueTermTemplateId: null,
      activeHighlightId: null,
      activeTab: 'brief',
      isAnalyzing: false,
      error: null,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('uses local rules on network failure and saves the result to history', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    useBriefStore.setState({ rawText: 'We need a modern website for our bakery.' });

    await useBriefStore.getState().analyzeRawText();

    const state = useBriefStore.getState();
    expect(state.isAnalyzing).toBe(false);
    expect(state.error).toBeNull();
    expect(state.currentBrief?.mode).toBe('local-rules');
    expect(state.currentBrief?.warnings.join(' ')).toContain('local mode');
    expect(state.history[0]).toBe(state.currentBrief);
  });

  test('uses local rules for a 5xx response without parsing its body', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: jest.fn().mockRejectedValue(new Error('not JSON')),
    }) as unknown as typeof fetch;
    useBriefStore.setState({ rawText: 'We need a modern website for our bakery.' });

    await useBriefStore.getState().analyzeRawText();

    expect(useBriefStore.getState().currentBrief?.mode).toBe('local-rules');
    expect(useBriefStore.getState().isAnalyzing).toBe(false);
  });

  test('times out the API request after about eight seconds and falls back locally', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((_input, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })
    ) as unknown as typeof fetch;
    useBriefStore.setState({ rawText: 'We need a modern website for our bakery.' });

    const analysis = useBriefStore.getState().analyzeRawText();
    await jest.advanceTimersByTimeAsync(8100);
    await analysis;

    expect(useBriefStore.getState().currentBrief?.mode).toBe('local-rules');
    expect(useBriefStore.getState().isAnalyzing).toBe(false);
    jest.useRealTimers();
  });

  test('keeps non-JSON 400, 413, and 429 responses as errors', async () => {
    for (const status of [400, 413, 429]) {
      const previousBrief = useBriefStore.getState().currentBrief;
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status,
        json: jest.fn().mockRejectedValue(new Error('not JSON')),
      }) as unknown as typeof fetch;
      useBriefStore.setState({ rawText: 'We need a modern website for our bakery.', error: null });

      await useBriefStore.getState().analyzeRawText();

      const state = useBriefStore.getState();
      expect(state.error).toBe('Failed to analyze request.');
      expect(state.currentBrief).toBe(previousBrief);
      expect(state.isAnalyzing).toBe(false);
    }
  });

  test('shows an error and clears loading if the local fallback fails', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    jest.spyOn(mergeAndVerifyModule, 'mergeAndVerifyBrief').mockImplementation(() => {
      throw new Error('local failure');
    });
    useBriefStore.setState({ rawText: 'We need a modern website for our bakery.' });

    await useBriefStore.getState().analyzeRawText();

    expect(useBriefStore.getState().error).toContain('Unable to analyze the request locally');
    expect(useBriefStore.getState().isAnalyzing).toBe(false);
  });

  test('saves, selects, deletes custom term templates, and preserves existing history', () => {
    const initial = useBriefStore.getState();
    const initialHistory = initial.history;
    expect(initial.selectedVagueTermTemplateId).toBeNull();
    const templateId = initial.saveVagueTermTemplate('Agency terms', ['future-ready', 'premium']);
    expect(templateId).toBeTruthy();
    expect(useBriefStore.getState().selectedVagueTermTemplateId).toBe(templateId);
    expect(useBriefStore.getState().vagueTermTemplates[0].terms).toEqual(['future-ready', 'premium']);

    useBriefStore.getState().selectVagueTermTemplate(null);
    expect(useBriefStore.getState().selectedVagueTermTemplateId).toBeNull();
    useBriefStore.getState().selectVagueTermTemplate(templateId);
    expect(useBriefStore.getState().history).toBe(initialHistory);

    useBriefStore.getState().deleteVagueTermTemplate(templateId!);
    expect(useBriefStore.getState().vagueTermTemplates).toHaveLength(0);
    expect(useBriefStore.getState().selectedVagueTermTemplateId).toBeNull();
    expect(useBriefStore.getState().history).toBe(initialHistory);
  });

  test('applies selected custom terms in browser fallback and sends them to the API', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    useBriefStore.setState({ rawText: 'We need a future-ready client portal for our team.' });
    useBriefStore.getState().saveVagueTermTemplate('Custom', ['future-ready']);

    await useBriefStore.getState().analyzeRawText();

    expect(
      useBriefStore.getState().currentBrief?.items.some(
        (item) => item.status === 'unclear' && item.quote === 'future-ready'
      )
    ).toBe(true);
    const requestBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body as string);
    expect(requestBody.customVagueTerms).toEqual(['future-ready']);
  });

  test('rejects custom templates outside API term limits', () => {
    expect(useBriefStore.getState().saveVagueTermTemplate('Too many', Array(31).fill('term'))).toBeNull();
    expect(useBriefStore.getState().saveVagueTermTemplate('Too long', ['x'.repeat(61)])).toBeNull();
  });

  test('updateItem syncs deliverable title and question text', () => {
    const state = useBriefStore.getState();
    const confirmedItem = state.currentBrief!.items.find((i) => i.status === 'confirmed')!;
    const unclearItem = state.currentBrief!.items.find((i) => i.status === 'unclear' && i.question)!;

    state.updateItem(confirmedItem.id, { title: 'Updated Storefront Scope' });
    state.updateItem(unclearItem.id, { question: 'What exact color palette do you prefer?' });

    const next = useBriefStore.getState().currentBrief!;
    expect(next.deliverables.find((d) => d.sourceItemId === confirmedItem.id)?.title).toBe(
      'Updated Storefront Scope'
    );
    expect(next.questions.find((q) => q.sourceItemId === unclearItem.id)?.question).toBe(
      'What exact color palette do you prefer?'
    );
  });

  test('changeItemStatus moves items and updates deliverables, questions, and stats', () => {
    const state = useBriefStore.getState();
    const confirmedItem = state.currentBrief!.items.find((i) => i.status === 'confirmed')!;
    const prevConfirmedCount = state.currentBrief!.stats.confirmedCount;

    state.changeItemStatus(confirmedItem.id, 'unclear');
    const afterDemote = useBriefStore.getState().currentBrief!;
    expect(afterDemote.stats.confirmedCount).toBe(prevConfirmedCount - 1);
    expect(afterDemote.deliverables.some((d) => d.sourceItemId === confirmedItem.id)).toBe(false);
  });

  test('addItem auto-demotes confirmed items that lack a verbatim quote', () => {
    useBriefStore.getState().addItem({
      title: 'Custom ERP sync',
      status: 'confirmed',
      category: 'Technical',
      quote: 'non-existent fabricated quote',
    });

    const added = useBriefStore
      .getState()
      .currentBrief!.items.find((i) => i.title === 'Custom ERP sync')!;
    expect(added.status).toBe('unclear');
    expect(added.demotedFromConfirmed).toBe(true);
    expect(
      useBriefStore.getState().currentBrief!.deliverables.some((d) => d.sourceItemId === added.id)
    ).toBe(false);
  });

  test('deleteItem removes linked deliverables and questions, and clearHistory empties history', () => {
    const state = useBriefStore.getState();
    const confirmedItem = state.currentBrief!.items.find((i) => i.status === 'confirmed')!;
    const unclearItem = state.currentBrief!.items.find((i) => i.status === 'unclear' && i.question)!;

    state.deleteItem(confirmedItem.id);
    state.deleteItem(unclearItem.id);

    const next = useBriefStore.getState().currentBrief!;
    expect(next.deliverables.some((d) => d.sourceItemId === confirmedItem.id)).toBe(false);
    expect(next.questions.some((q) => q.sourceItemId === unclearItem.id)).toBe(false);

    useBriefStore.getState().clearHistory();
    expect(useBriefStore.getState().history).toHaveLength(0);
  });
});
