import { describe, expect, it } from 'vitest';
import { applyPanelSize, estimatePanelPosition } from '../src/client/placement';
import { styles } from '../src/client/styles';

describe('浮层视口适配', () => {
	it('首帧面板比视口宽且高时，仍保留左上边距', () => {
		expect(estimatePanelPosition(
			{ left: 24, right: 144, top: 70, bottom: 98 },
			{ width: 224, height: 240 },
			{ width: 180, height: 120 },
		)).toEqual({ left: 12, top: 12 });
	});

	it('缩放后按 CSS 像素对齐，保留触发器和面板的小数坐标', () => {
		expect(estimatePanelPosition(
			{ left: 200, right: 340.25, top: 300.75, bottom: 328.75 },
			{ width: 224, height: 120.5 },
			{ width: 500, height: 400 },
		)).toEqual({ left: 116.25, top: 172.25 });
	});

	it('可用空间随窗口缩放恢复，不累计扣除边距或写入负尺寸', () => {
		const floating = document.createElement('div');
		Object.assign(floating.style, styles.menu);
		const { style } = floating;
		const resize = (availableWidth: number, availableHeight: number) =>
			applyPanelSize({ availableWidth, availableHeight, elements: { floating } });
		expect(style.maxWidth).toContain('var(--dsh-effort-picker-width');
		expect(style.maxHeight).toContain('var(--dsh-effort-picker-height');
		resize(156.5, -4);
		expect(style.getPropertyValue('--dsh-effort-picker-width')).toBe('156.5px');
		expect(style.getPropertyValue('--dsh-effort-picker-height')).toBe('0px');
		resize(600, 430.25);
		expect(style.getPropertyValue('--dsh-effort-picker-width')).toBe('600px');
		expect(style.getPropertyValue('--dsh-effort-picker-height')).toBe('430.25px');
		expect(style.width).toBe('224px');
	});

	it('短窗口时列表可滚动，分组和轨道不会被 flex 压扁', () => {
		expect(styles.menu.overflowY).toBe('auto');
		expect(styles.list.overflowY).toBe('auto');
		expect(styles.group.flexShrink).toBe(0);
		expect(styles.track.flexShrink).toBe(0);
	});
});
