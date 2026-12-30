import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { applyTypewriterEffect } from '../src/visual/igs-ui/typewriter-runtime.js';
import { applyClickWaitMark } from '../src/visual/igs-ui/click-wait-mark.js';

for (const scale of [1, 0.75]) {
    test(`typewriter: 合成层保留原框亚像素位置、尺寸与等待标记状态（缩放 ${scale}）`, t => {
        const { window } = new JSDOM('<div id="igs-overlay"><div id="igs-text">扫了一眼。</div></div>');
        t.after(() => window.close());
        const root = window.document.getElementById('igs-overlay');
        const text = window.document.getElementById('igs-text');
        applyClickWaitMark(root, { enabled: true });
        Object.defineProperty(text, 'offsetParent', { value: root });
        window.HTMLElement.prototype.getBoundingClientRect = function () {
            const [x, y, w, h] = this === text ? [7.375, 11.625, 718.625, 88.25] : [0, 0, parseFloat(this.style.width), parseFloat(this.style.height)];
            return { left: 10 + x * scale, top: 20 + y * scale, width: w * scale, height: h * scale };
        };
        window.HTMLElement.prototype.animate = () => ({ cancel() {}, addEventListener() {} });
        const job = applyTypewriterEffect(text, { enabled: true, mode: 'soft', reducedMotion: false });
        assert.equal(job.animated, true);
        const overlay = root.querySelector('.igs-tw-reveal');
        const face = overlay.querySelector('#igs-text');
        assert.equal(overlay.style.left, '7.375px');
        assert.equal(overlay.style.top, '11.625px');
        assert.equal(face.style.width, '718.625px');
        assert.equal(face.style.height, '88.25px');
        assert.equal(face.dataset.igsTypewriter, 'running');
        assert.equal(text.dataset.igsTypewriter, 'running');
        assert.equal(root.dataset.igsClickWait, 'on');
        job.finish();
        assert.equal(text.dataset.igsTypewriter, 'complete');
        assert.equal(root.dataset.igsClickWait, 'on');
        assert.equal(root.querySelector('.igs-tw-reveal'), null);
        assert.equal(text.style.visibility, '');
    });
}

test('typewriter: 无法合成或无正文时不残留 running', t => {
    const { window } = new JSDOM('<div id="igs-text"></div>');
    t.after(() => window.close());
    const text = window.document.getElementById('igs-text');
    for (const body of ['', '正文']) {
        text.textContent = body;
        const job = applyTypewriterEffect(text, { enabled: true, reducedMotion: false });
        assert.equal(job.animated, false);
        assert.equal(text.dataset.igsTypewriter, 'complete');
    }
});
