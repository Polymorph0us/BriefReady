import { useBriefStore } from '@/store/useBriefStore';
import { mergeAndVerifyBrief } from '../mergeAndVerify';

describe('useBriefStore synchronization & Zero Silent Assumptions', () => {
  beforeEach(() => {
    const brief = mergeAndVerifyBrief({
      rawText: 'We need an e-commerce website to view our menu and make it modern ASAP.',
    });
    useBriefStore.setState({
      rawText: brief.rawText,
      currentBrief: brief,
      history: [brief],
      activeHighlightId: null,
      activeTab: 'brief',
      isAnalyzing: false,
      error: null,
    });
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
