import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
	cleanup();
});

if (typeof window !== 'undefined') {
	if (typeof window.PointerEvent === 'undefined') {
		// Keep pointer identity in the synthetic events so cancellation tests exercise it.
		class TestPointerEvent extends MouseEvent {
			readonly pointerId: number;
			readonly isPrimary: boolean;
			readonly pointerType: string;
			constructor(type: string, init: PointerEventInit = {}) {
				super(type, init);
				this.pointerId = init.pointerId ?? 0;
				this.isPrimary = init.isPrimary ?? true;
				this.pointerType = init.pointerType ?? '';
			}
		}
		Object.defineProperty(window, 'PointerEvent', { configurable: true, value: TestPointerEvent });
	}
	const proto = Element.prototype as Element & {
		setPointerCapture?: () => void;
		releasePointerCapture?: () => void;
		hasPointerCapture?: () => boolean;
	};
	if (typeof proto.setPointerCapture !== 'function') {
		Object.defineProperty(proto, 'setPointerCapture', { configurable: true, value: () => {} });
	}
	if (typeof proto.releasePointerCapture !== 'function') {
		Object.defineProperty(proto, 'releasePointerCapture', { configurable: true, value: () => {} });
	}
	if (typeof proto.hasPointerCapture !== 'function') {
		Object.defineProperty(proto, 'hasPointerCapture', { configurable: true, value: () => false });
	}
	if (typeof HTMLElement.prototype.scrollIntoView !== 'function') {
		Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: () => {} });
	}
}
