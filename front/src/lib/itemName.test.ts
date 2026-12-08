import { describe, it, expect } from 'vitest';
import { itemNameMap } from '@/store';
import { itemName } from './itemName';

describe('itemName', () => {
    it('drops the id and never shows it for unknown items', () => {
        itemNameMap.value = { 100: '雷楠的證明 100' };
        expect(itemName(100)).toBe('雷楠的證明');
        expect(itemName(7)).toBe('未知物品');
    });
});
