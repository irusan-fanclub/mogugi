// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import ItemIcon from './ItemIcon.vue';
import { itemNameMap } from '@/store';

describe('ItemIcon', () => {
    it('falls back to the name initial on image error, name in title', async () => {
        itemNameMap.value = { 100: '深淵的證明' };
        const w = mount(ItemIcon, { props: { itemClass: 100 } });
        expect(w.attributes('title')).toBe('深淵的證明');
        await w.get('img').trigger('error');
        expect(w.find('img').exists()).toBe(false);
        expect(w.text()).toBe('深');
    });
    it('uses Item <id> for unknown items and shows count only above 1', () => {
        itemNameMap.value = {};
        expect(mount(ItemIcon, { props: { itemClass: 7 } }).attributes('title')).toBe('Item 7');
        expect(mount(ItemIcon, { props: { itemClass: 7, count: 1 } }).find('.count').exists()).toBe(false);
        expect(mount(ItemIcon, { props: { itemClass: 7, count: 3 } }).get('.count').text()).toBe('3');
    });
});
