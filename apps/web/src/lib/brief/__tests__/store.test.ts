import { useBriefStore } from '@/store/useBriefStore';
import { mergeAndVerifyBrief } from '@briefready/core';

jest.mock('@briefready/core', () => {
  const actual = jest.requireActual('@briefready/core');
  return {
    ...actual,
    mergeAndVerifyBrief: jest.fn((...args: Parameters<typeof actual.mergeAndVerifyBrief>) =>
      actual.mergeAndVerifyBrief(...args)
    ),
  };
});

describe('useBriefStore synchronization & Zero Silent Assumptions', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    const brief = mergeAndVerifyBrief({
      rawText: 'We need an e-commerce website to view our menu and make it modern ASAP.',
    });
    useBriefStore.setState({
      rawText: brief.rawText,
      templateHint: 'auto',
      vagueTermFilter: 'auto',
      historyEnabled: true,
      currentBrief: brief,
      history: [brief],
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
    expect(state.currentBrief?.mode).toBe('local');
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

    expect(useBriefStore.getState().currentBrief?.mode).toBe('local');
    expect(useBriefStore.getState().isAnalyzing).toBe(false);
  });

  test('times out the API request after 18 seconds and falls back locally', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn((_input, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })
    ) as unknown as typeof fetch;
    useBriefStore.setState({ rawText: 'We need a modern website for our bakery.' });

    const analysis = useBriefStore.getState().analyzeRawText();
    await jest.advanceTimersByTimeAsync(18_100);
    await analysis;

    expect(useBriefStore.getState().currentBrief?.mode).toBe('local');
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
    (mergeAndVerifyBrief as jest.Mock).mockImplementationOnce(() => {
      throw new Error('local failure');
    });
    useBriefStore.setState({ rawText: 'We need a modern website for our bakery.' });

    await useBriefStore.getState().analyzeRawText();

    expect(useBriefStore.getState().error).toContain('Unable to analyze the request locally');
    expect(useBriefStore.getState().isAnalyzing).toBe(false);
  });

  test('uses the selected industry word filter in browser fallback and API requests', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    useBriefStore.setState({
      rawText: 'We need a scalable web portal for our team.',
      templateHint: 'saas',
    });

    await useBriefStore.getState().analyzeRawText();

    expect(
      useBriefStore.getState().currentBrief?.items.some(
        (item) => item.status === 'unclear' && item.quote === 'scalable'
      )
    ).toBe(true);
    const requestBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body as string);
    expect(requestBody.templateHint).toBe('saas');
    expect(requestBody.vagueTermFilter).toBe('saas');
    expect(requestBody).not.toHaveProperty('customVagueTerms');
  });

  test('allows a manual word-filter override independent of the project type', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;
    useBriefStore.setState({
      rawText: 'We need a scalable web portal for our team.',
      templateHint: 'ecommerce',
      vagueTermFilter: 'saas',
    });

    await useBriefStore.getState().analyzeRawText();

    expect(
      useBriefStore.getState().currentBrief?.items.some(
        (item) => item.status === 'unclear' && item.quote === 'scalable'
      )
    ).toBe(true);
    const requestBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body as string);
    expect(requestBody.templateHint).toBe('ecommerce');
    expect(requestBody.vagueTermFilter).toBe('saas');
  });

  test('demotes unsupported confirmed edits to unclear with user_note provenance and syncs question text', () => {
    const state = useBriefStore.getState();
    const confirmedItem = state.currentBrief!.items.find((i) => i.status === 'confirmed')!;
    const unclearItem = state.currentBrief!.items.find((i) => i.status === 'unclear' && i.question)!;

    state.updateItem(confirmedItem.id, { title: 'Updated Storefront Scope' });
    state.updateItem(unclearItem.id, { question: 'What exact color palette do you prefer?' });

    const next = useBriefStore.getState().currentBrief!;
    const editedConfirmed = next.items.find((i) => i.id === confirmedItem.id)!;
    expect(editedConfirmed.status).toBe('unclear');
    expect(editedConfirmed.demotedFromConfirmed).toBe(true);
    expect(editedConfirmed.provenance).toBe('user_note');
    expect(next.deliverables.some((d) => d.sourceItemId === confirmedItem.id)).toBe(false);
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

  test('respects opt-in history and prunes expired entries', () => {
    useBriefStore.getState().setHistoryEnabled(false);
    expect(useBriefStore.getState().history).toHaveLength(0);

    const expiredBrief = {
      ...useBriefStore.getState().currentBrief!,
      id: 'expired-brief',
      createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
    };
    useBriefStore.setState({ history: [expiredBrief] });
    useBriefStore.getState().setHistoryEnabled(true);

    expect(useBriefStore.getState().history.some((h) => h.id === 'expired-brief')).toBe(false);
  });
});
