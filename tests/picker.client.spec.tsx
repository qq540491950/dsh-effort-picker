import { createElement as h } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CodexEffortPicker } from '../src/client/picker';
import type { ModelSelection } from '../src/client/model';
import type { ModelDirectory } from '../src/client/services';
import { createModelDirectory, snapshot, type FakeModelDirectory } from './fixtures';

// The picker only needs @floating-ui/dom for real viewport placement; jsdom has no layout,
// so position math is covered by the existing pure estimatePanelPosition assertions.
vi.mock('@floating-ui/dom', () => ({
	computePosition: async () => ({ x: 0, y: 0 }),
	autoUpdate: () => () => {},
	offset: () => ({}),
	flip: () => ({}),
	shift: () => ({}),
	size: () => ({}),
}));

type User = ReturnType<typeof userEvent.setup>;

function seat(directory: FakeModelDirectory, locked = false) {
	return { locked, resolve: () => ({ available: true, directory: directory as unknown as ModelDirectory }) };
}

async function open(user: User) {
	const trigger = screen.getByRole('button', { name: /^选择模型/ });
	await user.click(trigger);
	return trigger;
}

describe('CodexEffortPicker interaction', () => {
	it('鼠标打开后焦点在触发器，Esc 关闭并把焦点还给它', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		const trigger = await open(user);

		expect(trigger).toHaveFocus();
		expect(screen.getByRole('dialog', { name: '模型与推理等级' })).toBeInTheDocument();

		await user.keyboard('{Escape}');
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();
	});

	it('Tab 在触发器与面板控件之间循环', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		const trigger = await open(user);
		const modelButton = screen.getByRole('button', { name: /选择模型，当前/ });
		const slider = screen.getByRole('slider', { name: '推理等级' });

		await user.tab();
		expect(modelButton).toHaveFocus();
		await user.tab();
		expect(slider).toHaveFocus();
		await user.tab();
		expect(trigger).toHaveFocus();
	});

	it('Shift+Tab 从模型列表退回根面板，再按一次关闭', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		const trigger = await open(user);
		await user.tab();
		const modelButton = screen.getByRole('button', { name: /选择模型，当前/ });

		await user.keyboard('{Enter}');
		const currentRow = await screen.findByRole('menuitemradio', { name: /GLM 5.3 Flash/ });
		expect(currentRow).toHaveFocus();

		await user.keyboard('{Shift>}{Tab}{/Shift}');
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		// 根面板标题区是重新挂载的，旧引用已脱离 DOM，必须重新查询。
		expect(screen.getByRole('button', { name: /选择模型，当前/ })).toHaveFocus();

		await user.keyboard('{Shift>}{Tab}{/Shift}');
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(trigger).toHaveFocus();
	});

	it('模型列表用上下键移动，Enter 提交所选模型', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		await user.tab();

		await user.keyboard('{Enter}');
		const currentRow = await screen.findByRole('menuitemradio', { name: /GLM 5.3 Flash/ });
		expect(currentRow).toHaveFocus();

		await user.keyboard('{ArrowDown}');
		const otherRow = screen.getByRole('menuitemradio', { name: /Other Model/ });
		expect(otherRow).toHaveFocus();

		await user.keyboard('{Enter}');
		await waitFor(() => {
			expect(directory.select).toHaveBeenCalledWith({
				provider: 'cpa',
				model: 'cn:other',
				reasoningEffort: 'max',
			});
		});
		expect(screen.getByRole('button', { name: /选择模型，当前/ })).toHaveFocus();
	});

	it('模型多时不再显示搜索，Home/End 仍可导航并提交', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory(snapshot({
			current: { provider: 'many', model: 'm-1' },
			groups: [{
				id: 'many',
				name: 'Many',
				models: Array.from({ length: 5 }, (_, index) => ({
					id: `m-${String(index + 1)}`,
					name: `Model ${String(index + 1)}`,
				})),
			}],
		}));
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		await user.tab();
		await user.keyboard('{Enter}');

		expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
		expect(screen.getAllByRole('menuitemradio')).toHaveLength(5);
		expect(screen.getByRole('menuitemradio', { name: /Model 1/ })).toHaveFocus();

		await user.keyboard('{End}');
		const last = screen.getByRole('menuitemradio', { name: /Model 5/ });
		expect(last).toHaveFocus();
		await user.keyboard('{Enter}');
		await waitFor(() => {
			expect(directory.select).toHaveBeenCalledWith({ provider: 'many', model: 'm-5' });
		});
	});

	it('模型名下钻入口不带恒为 false 的 aria-expanded', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		await user.tab();

		// 下钻会把标题区整块卸载，没有"展开/折叠"状态可表达；留着 aria-expanded={false}
		// 只会让读屏念出一个永远是"折叠"的开关。入口语义由 aria-haspopup="menu" 表达。
		expect(screen.getByRole('button', { name: /选择模型，当前/ })).not.toHaveAttribute('aria-expanded');
	});

	it('模型未声明推理能力时，沿用档位带「（沿用）」后缀而不是裸 id', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory(snapshot({
			current: { provider: 'huawei', model: 'hw-1' },
			retainedEffort: 'high',
		}));
		render(<CodexEffortPicker {...seat(directory)} />);
		const trigger = await open(user);
		const dialog = screen.getByRole('dialog', { name: '模型与推理等级' });

		// hw-1 没有 reasoning 声明，面板回落到会话沿用的档位。裸显 `high` 与档位显示名
		// （Low/Medium/…）风格脱节，也说不清这格不是用户在滑杆上选的——补「（沿用）」。
		expect(within(dialog).getByText('high（沿用）')).toBeInTheDocument();
		expect(trigger).toHaveTextContent('high（沿用）');
	});

	it('模型名过长被截断时，悬停 title 显示模型全称', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		await user.tab();
		await user.keyboard('{Enter}');

		// 行内名称被省略号截断时，悬停是唯一能看全的地方：title 必须以模型全称开头；
		// 有档位的模型顺带保留「N 档可选」提示，无档位的只给全称。
		expect(screen.getByRole('menuitemradio', { name: /Other Model/ })).toHaveAttribute(
			'title',
			'Other Model · 2 档可选',
		);
		expect(screen.getByRole('menuitemradio', { name: /HW One/ })).toHaveAttribute('title', 'HW One');
	});

	it('焦点移出面板会关闭', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);

		const outside = document.createElement('button');
		outside.textContent = 'outside';
		document.body.appendChild(outside);
		outside.focus();

		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		outside.remove();
	});

	it('pending 时行禁用、模型页不显示滑杆，完成后回根面板', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		let release: ((value: { ok: true }) => void) | undefined;
		const gate = new Promise<{ ok: true }>((resolve) => {
			release = resolve;
		});
		directory.select.mockImplementation(async (selection: ModelSelection) => {
			directory.set({ ...directory.get(), pending: selection });
			const outcome = await gate;
			directory.set({ ...directory.get(), pending: null, current: selection });
			return outcome;
		});

		render(<CodexEffortPicker {...seat(directory)} />);
		const trigger = await open(user);
		await user.tab();
		await user.keyboard('{Enter}');
		const row = await screen.findByRole('menuitemradio', { name: /Other Model/ });

		await user.click(row);
		expect(trigger).toHaveFocus();
		expect(row).toBeDisabled();
		expect(row.querySelector('[data-state="ongoing"]')).not.toBeNull();
		expect(screen.getByRole('status')).toHaveTextContent('正在保存选择');
		// 模型列表页不显示思考强度：标题区与滑杆整块不渲染。
		expect(screen.queryByRole('slider', { name: '推理等级' })).not.toBeInTheDocument();

		release?.({ ok: true });
		await waitFor(() => {
			expect(screen.getByRole('slider', { name: '推理等级' })).toHaveAttribute('tabindex', '0');
		});
		expect(screen.getByRole('status')).toHaveTextContent('已选用该模型的最高档，下一条消息生效');
	});

	it('滑杆拖拽只提交一次；pointercancel 与右键不提交', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		const track = screen.getByRole('slider', { name: '推理等级' });
		vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
			left: 0,
			top: 0,
			right: 200,
			bottom: 22,
			width: 200,
			height: 22,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		} as DOMRect);

		fireEvent.pointerDown(track, { clientX: 100, pointerId: 1, button: 0, isPrimary: true });
		expect(directory.select).not.toHaveBeenCalled();
		fireEvent.pointerMove(track, { clientX: 190, pointerId: 1, buttons: 1 });
		fireEvent.pointerUp(track, { clientX: 190, pointerId: 1 });
		await waitFor(() => expect(directory.select).toHaveBeenCalledTimes(1));
		expect(directory.select).toHaveBeenLastCalledWith({
			provider: 'cpa',
			model: 'cn:glm-5.3-flash',
			reasoningEffort: 'max',
		});

		directory.select.mockClear();
		fireEvent.pointerDown(track, { clientX: 0, pointerId: 2, button: 0, isPrimary: true });
		fireEvent.pointerCancel(track, { pointerId: 2 });
		expect(directory.select).not.toHaveBeenCalled();

		fireEvent.pointerDown(track, { clientX: 190, pointerId: 3, button: 2, isPrimary: true });
		fireEvent.pointerUp(track, { clientX: 190, pointerId: 3, button: 2 });
		expect(directory.select).not.toHaveBeenCalled();
	});

	it('默认显示最高档时，向右不会跳到最低档，向左从显示档位降一档', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory(snapshot({
			current: { provider: 'cpa', model: 'cn:glm-5.3-flash', reasoningEffort: 'obsolete' },
		}));
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		const track = screen.getByRole('slider', { name: '推理等级' });
		expect(track).toHaveAttribute('aria-valuetext', 'Max');
		track.focus();
		await user.keyboard('{ArrowRight}');
		expect(directory.select).not.toHaveBeenCalled();
		await user.keyboard('{ArrowLeft}');
		await waitFor(() => expect(directory.select).toHaveBeenCalledWith(
			{ provider: 'cpa', model: 'cn:glm-5.3-flash', reasoningEffort: 'high' },
		));
		expect(track).toHaveFocus();
		await user.keyboard('{ArrowUp}');
		await waitFor(() => expect(track).toHaveAttribute('aria-valuetext', 'Max'));
		await user.keyboard('{ArrowDown}');
		await waitFor(() => expect(track).toHaveAttribute('aria-valuetext', 'High'));
	});

	it('忽略其他指针，切模型或切会话后不提交旧手势', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		const nextDirectory = createModelDirectory();
		const ui = render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		const track = screen.getByRole('slider', { name: '推理等级' });
		vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
			left: 0, top: 0, right: 200, bottom: 22, width: 200, height: 22, x: 0, y: 0,
			toJSON: () => ({}),
		} as DOMRect);
		fireEvent.pointerDown(track, { clientX: 10, pointerId: 1, button: 0, isPrimary: true });
		fireEvent.pointerUp(track, { clientX: 190, pointerId: 2 });
		expect(directory.select).not.toHaveBeenCalled();
		fireEvent.pointerUp(track, { clientX: 190, pointerId: 1 });
		await waitFor(() => expect(directory.select).toHaveBeenCalledTimes(1));
		directory.select.mockClear();

		fireEvent.pointerDown(track, { clientX: 190, pointerId: 3, button: 0, isPrimary: true });
		act(() => directory.set({
			...directory.get(), current: { provider: 'cpa', model: 'cn:other', reasoningEffort: 'low' },
		}));
		expect(track).toHaveAttribute('aria-valuetext', 'Low');
		fireEvent.pointerUp(track, { clientX: 190, pointerId: 3 });
		expect(directory.select).not.toHaveBeenCalled();

		fireEvent.pointerDown(track, { clientX: 190, pointerId: 4, button: 0, isPrimary: true });
		ui.rerender(<CodexEffortPicker {...seat(nextDirectory)} />);
		fireEvent.pointerUp(track, { clientX: 190, pointerId: 4 });
		expect(directory.select).not.toHaveBeenCalled();
		expect(nextDirectory.select).not.toHaveBeenCalled();
	});

	it.each(['模型列表', '不可用', '关闭面板'])('拖动中切到%s后返回，不保留旧指针或预览', async (mode) => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		const ui = render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		const drag = (pointerId: number) => {
			const track = screen.getByRole('slider');
			vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 22));
			fireEvent.pointerDown(track, { clientX: 10, pointerId, button: 0, isPrimary: true });
			expect(track).toHaveAttribute('aria-valuetext', 'Off');
			return track;
		};
		drag(1);
		if (mode === '模型列表') await user.keyboard('{Tab}{Enter}');
		else if (mode === '关闭面板') await user.keyboard('{Escape}');
		else ui.rerender(<CodexEffortPicker resolve={() => ({ ...seat(directory).resolve(), available: false })} />);
		expect(screen.queryByRole('slider')).toBeNull();
		fireEvent.pointerUp(document.body, { pointerId: 1 });
		if (mode === '模型列表') await user.keyboard('{Escape}');
		else if (mode === '关闭面板') await open(user);
		else ui.rerender(<CodexEffortPicker {...seat(directory)} />);
		expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', 'Medium');
		expect(directory.select).not.toHaveBeenCalled();
		fireEvent.pointerUp(drag(2), { pointerId: 2, clientX: 10 });
		await waitFor(() => expect(directory.select).toHaveBeenCalledTimes(1));
	});

	it('捕获失败、丢失或鼠标无按键时放弃本次手势，不阻塞下次选择', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		const track = screen.getByRole('slider');
		vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 22));
		const capture = vi.fn().mockImplementationOnce(() => { throw new DOMException('capture failed'); });
		Object.defineProperty(track, 'setPointerCapture', { configurable: true, value: capture });
		const down = () => fireEvent.pointerDown(track, { clientX: 10, pointerId: 1, button: 0, isPrimary: true });
		const hover = () => fireEvent.pointerMove(track, { clientX: 190, pointerId: 1, pointerType: 'mouse', buttons: 0 });
		down();
		expect(capture).toHaveBeenCalledOnce();
		fireEvent.pointerUp(document.body, { pointerId: 1 });
		hover();
		expect(track).toHaveAttribute('aria-valuetext', 'Medium');
		down();
		expect(track).toHaveAttribute('aria-valuetext', 'Off');
		fireEvent.lostPointerCapture(track, { pointerId: 1 });
		expect(track).toHaveAttribute('aria-valuetext', 'Medium');
		down();
		hover();
		expect(track).toHaveAttribute('aria-valuetext', 'Medium');
		fireEvent.pointerUp(track, { pointerId: 1, clientX: 190 });
		expect(directory.select).not.toHaveBeenCalled();
		down();
		fireEvent.pointerUp(track, { pointerId: 1, clientX: 10 });
		await waitFor(() => expect(directory.select).toHaveBeenCalledTimes(1));
	});

	it('A → B → A 分别持有提交锁；旧作用域只能解锁，不能把错误带回面板', async () => {
		const user = userEvent.setup();
		const a = createModelDirectory();
		const b = createModelDirectory();
		let finishA!: () => void;
		let finishB!: () => void;
		a.select.mockImplementationOnce(() => new Promise((_, reject) => { finishA = () => reject(new Error('旧 A')); }));
		b.select.mockImplementationOnce(() => new Promise((_, reject) => { finishB = () => reject(new Error('旧 B')); }));
		const ui = render(<CodexEffortPicker {...seat(a)} />);
		await open(user);
		const submit = async () => {
			screen.getByRole('slider').focus();
			await user.keyboard('{ArrowRight}');
		};
		await submit();
		ui.rerender(<CodexEffortPicker {...seat(b)} />);
		await submit();
		expect(b.select).toHaveBeenCalledTimes(1);
		ui.rerender(<CodexEffortPicker {...seat(a)} />);
		expect(screen.getByRole('slider')).toHaveAttribute('aria-disabled', 'true');
		await submit();
		expect(a.select).toHaveBeenCalledTimes(1);
		await act(async () => finishB());
		expect(screen.getByRole('status')).toHaveTextContent('正在保存选择');
		expect(screen.queryByText(/旧 B/)).toBeNull();
		expect(screen.getByRole('slider')).toHaveAttribute('aria-disabled', 'true');
		await act(async () => finishA());
		expect(screen.queryByText(/旧 A/)).toBeNull();
		expect(screen.getByRole('slider')).not.toHaveAttribute('aria-disabled');
		await submit();
		expect(a.select).toHaveBeenCalledTimes(2);
		ui.rerender(<CodexEffortPicker {...seat(b)} />);
		await submit();
		expect(b.select).toHaveBeenCalledTimes(2);
	});

	it('同目录重新挂载仍保留在途锁，完成后解除', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		let finish!: () => void;
		directory.select.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
		const ui = render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		screen.getByRole('slider').focus();
		await user.keyboard('{ArrowRight}');
		ui.unmount();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		expect(screen.getByRole('slider')).toHaveAttribute('aria-disabled', 'true');
		await act(async () => finish());
		expect(screen.getByRole('slider')).not.toHaveAttribute('aria-disabled');
	});

	it.each(['返回失败', '拒绝', '同步抛错', '切回原模型'])('同目录切换模型后不显示旧档位错误：%s', async (mode) => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		const original = directory.get();
		const switchModel = () => directory.set({
			...original, current: { provider: 'cpa', model: 'cn:other', reasoningEffort: 'low' },
		});
		let finish!: () => void;
		directory.select.mockImplementationOnce(() => {
			if (mode === '同步抛错') {
				switchModel();
				throw new Error('过期错误');
			}
			return new Promise((resolve, reject) => {
				finish = () => {
					if (mode === '拒绝') reject(new Error('过期错误'));
					else resolve({ ok: false, error: { code: 'bad', message: '过期错误' } });
				};
			});
		});
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		screen.getByRole('slider').focus();
		await user.keyboard('{ArrowRight}');
		expect(directory.select).toHaveBeenCalledOnce();
		if (mode !== '同步抛错') {
			act(() => {
				switchModel();
				if (mode === '切回原模型') directory.set(original);
			});
			expect(screen.getByRole('slider')).toHaveAttribute('aria-disabled', 'true');
			await act(async () => finish());
		}
		expect(screen.getByRole('slider')).not.toHaveAttribute('aria-disabled');
		expect(screen.queryByText(/过期错误/)).toBeNull();
	});

	it('已显示的失败不会跟随同名模型跨 provider 或在切回后重现', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		directory.select.mockRejectedValueOnce(new Error('本模型失败'));
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		screen.getByRole('slider').focus();
		await user.keyboard('{ArrowRight}');
		expect(await screen.findByText(/本模型失败/)).toBeInTheDocument();
		const original = directory.get();
		act(() => directory.set({ ...original, current: { provider: 'new', model: 'cn:glm-5.3-flash' } }));
		expect(screen.queryByText(/本模型失败/)).toBeNull();
		act(() => directory.set(original));
		expect(screen.queryByText(/本模型失败/)).toBeNull();
	});

	it('主动切换成功后显示最高档提示，外部切走再切回时不重现', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		const initial = directory.get();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		await user.keyboard('{Tab}{Enter}{ArrowDown}{Enter}');
		expect(await screen.findByText(/已选用该模型的最高档/)).toBeInTheDocument();
		const selected = directory.get();
		act(() => {
			directory.set(initial);
			directory.set(selected);
		});
		expect(screen.queryByText(/已选用该模型的最高档/)).toBeNull();
	});

	it('保存期间提示并阻止重复提交，失败后保留原档位', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		let finish!: (result: { ok: false; error: { code: string; message: string } }) => void;
		directory.select.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);
		const track = screen.getByRole('slider', { name: '推理等级' });
		track.focus();
		await user.keyboard('{ArrowRight}{ArrowRight}');
		expect(directory.select).toHaveBeenCalledTimes(1);
		expect(screen.getByRole('status')).toHaveTextContent('正在保存选择');
		expect(track).toHaveAttribute('aria-disabled', 'true');
		expect(track).toHaveAttribute('aria-valuetext', 'Medium');
		act(() => finish({ ok: false, error: { code: 'bad', message: '试一次失败' } }));
		await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('试一次失败'));
		expect(track).not.toHaveAttribute('aria-disabled');
		expect(track).toHaveAttribute('aria-valuetext', 'Medium');
	});

	it('空目录与 provider 失败都有可读状态', async () => {
		const user = userEvent.setup();
		const failed = createModelDirectory(snapshot({
			groups: [],
			failures: [{ id: 'bad', name: 'Broken Provider', message: 'catalog offline' }],
		}));
		const first = render(<CodexEffortPicker {...seat(failed)} />);
		await open(user);
		await user.tab();
		await user.keyboard('{Enter}');
		expect(await screen.findByText('catalog offline')).toBeInTheDocument();
		expect(screen.getByText('Broken Provider')).toBeInTheDocument();
		first.unmount();

		const empty = createModelDirectory(snapshot({ groups: [], current: null, failures: [] }));
		render(<CodexEffortPicker {...seat(empty)} />);
		await open(user);
		await user.tab();
		await user.keyboard('{Enter}');
		expect(await screen.findByText('暂无可用模型')).toBeInTheDocument();
	});

	it('选择被拒：已知错误码翻成中文，未知码保留原文', async () => {
		const user = userEvent.setup();
		// 提交一次档位（触发器上的 ArrowRight → 下一档），让 directory.select 走到拒绝分支。
		const commit = async (): Promise<void> => {
			await open(user);
			await user.keyboard('{ArrowRight}');
		};

		const held = createModelDirectory();
		held.select.mockResolvedValue({ ok: false, error: { code: 'session/writer-held', message: 'held' } });
		const first = render(<CodexEffortPicker {...seat(held)} />);
		await commit();
		expect(await screen.findByText('另一个 DSH 实例正在写这个会话，请先退出它再重试')).toBeInTheDocument();
		first.unmount();

		// 官方 select 契约只有 code/message：没收录的码原样透出，不吞信息。
		const unknown = createModelDirectory();
		unknown.select.mockResolvedValue({ ok: false, error: { code: 'weird/code', message: 'boom' } });
		render(<CodexEffortPicker {...seat(unknown)} />);
		await commit();
		expect(await screen.findByText('weird/code: boom')).toBeInTheDocument();
	});

	it('点击面板外关闭，点击面板内不关闭', async () => {
		const user = userEvent.setup();
		const directory = createModelDirectory();
		render(<CodexEffortPicker {...seat(directory)} />);
		await open(user);

		fireEvent.mouseDown(screen.getByRole('dialog'));
		expect(screen.getByRole('dialog')).toBeInTheDocument();

		fireEvent.mouseDown(document.body);
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
	});
});
