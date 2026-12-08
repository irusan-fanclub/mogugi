// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import StatusIcon from './StatusIcon.vue';

describe('StatusIcon', () => {
    it('shows the first character when the image fails to load', async () => {
        const w = mount(StatusIcon, { props: { src: 'x.png', name: '火焰' } });
        expect(w.find('img').attributes('alt')).toBe('火焰');
        await w.find('img').trigger('error');
        expect(w.find('img').exists()).toBe(false);
        expect(w.find('.si-miss').text()).toBe('火');
    });
});
