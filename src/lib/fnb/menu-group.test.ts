import { describe, expect, it } from 'vitest';
import { groupMenuByCategory } from './menu-group';

describe('groupMenuByCategory', () => {
  it('keeps the order of first appearance, for categories and for items', () => {
    const items = [
      { id: 'a', category: 'ขนมหวาน' },
      { id: 'b', category: 'เครื่องดื่ม' },
      { id: 'c', category: 'ขนมหวาน' },
    ];
    expect(groupMenuByCategory(items)).toEqual([
      ['ขนมหวาน', [items[0], items[2]]],
      ['เครื่องดื่ม', [items[1]]],
    ]);
  });

  it('is empty for an empty menu and does not change its input', () => {
    const items = Object.freeze([{ id: 'a', category: 'x' }]);
    expect(groupMenuByCategory([])).toEqual([]);
    expect(groupMenuByCategory(items)).toEqual([['x', [items[0]]]]);
  });
});
