import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../frontend/App';
import { study } from '../frontend/study/controller';
afterEach(() => { cleanup(); study.clear(); });
describe('participant interface', () => {
  it('requires explicit consent before enabling camera initialization', () => {
    render(<MemoryRouter initialEntries={['/study/event']}><App/></MemoryRouter>);
    const button = screen.getByRole('button', { name: '同意并启动摄像头' });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(button).toBeEnabled(); expect(document.querySelector('script[src*=webgazer]')).toBeNull();
  });
  it('renders semantic AOIs and functional demo action without camera', () => {
    render(<MemoryRouter initialEntries={['/pages/course']}><App/></MemoryRouter>);
    expect(document.querySelector('[data-attention-id=schedule]')).toHaveTextContent('每周三');
    fireEvent.click(screen.getByRole('button', { name: '加入选课演示清单 ↗' }));
    expect(screen.getByRole('button', { name: '已加入演示清单 ✓' })).toHaveAttribute('aria-pressed', 'true');
  });
});
