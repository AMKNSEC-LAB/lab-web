/* ===========================
   AI 투자 리서치 - 프론트엔드
   =========================== */

document.addEventListener('DOMContentLoaded', () => {
    const queryInput = document.getElementById('queryInput');
    const runBtn = document.getElementById('runBtn');
    const runBtnText = document.getElementById('runBtnText');
    const pipeline = document.getElementById('pipeline');
    const pipelineStatus = document.getElementById('pipelineStatus');
    const sourcesBox = document.getElementById('sourcesBox');
    const sourcesList = document.getElementById('sourcesList');
    const sourceCount = document.getElementById('sourceCount');
    const reportBox = document.getElementById('reportBox');
    const errorBox = document.getElementById('errorBox');

    const PHASE_ORDER = ['explore', 'search', 'fetch', 'synthesize', 'done'];
    const seenSources = new Set();
    let reportMarkdown = '';
    let running = false;

    document.querySelectorAll('.example-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
            queryInput.value = chip.dataset.query;
            runResearch();
        });
    });

    runBtn.addEventListener('click', runResearch);
    queryInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            runResearch();
        }
    });

    function resetUI() {
        reportMarkdown = '';
        seenSources.clear();
        pipeline.hidden = false;
        sourcesBox.hidden = true;
        sourcesList.innerHTML = '';
        sourceCount.textContent = '0';
        reportBox.hidden = true;
        reportBox.innerHTML = '';
        errorBox.hidden = true;
        errorBox.textContent = '';
        pipelineStatus.textContent = '';
        pipeline.querySelectorAll('.pipeline-step').forEach((step) => {
            step.classList.remove('active', 'complete');
        });
    }

    function setPhase(phase, message) {
        const idx = PHASE_ORDER.indexOf(phase);
        pipeline.querySelectorAll('.pipeline-step').forEach((step) => {
            const stepIdx = PHASE_ORDER.indexOf(step.dataset.phase);
            step.classList.remove('active', 'complete');
            if (stepIdx < idx) step.classList.add('complete');
            if (stepIdx === idx) step.classList.add('active');
        });
        if (message) pipelineStatus.textContent = message;
    }

    function addSource(title, url) {
        if (seenSources.has(url)) return;
        seenSources.add(url);
        sourcesBox.hidden = false;
        sourceCount.textContent = String(seenSources.size);
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = title;
        li.appendChild(a);
        sourcesList.appendChild(li);
    }

    function renderReport() {
        reportBox.hidden = false;
        if (window.marked) {
            reportBox.innerHTML = window.marked.parse(reportMarkdown);
        } else {
            reportBox.textContent = reportMarkdown;
        }
    }

    async function runResearch() {
        if (running) return;
        const query = queryInput.value.trim();
        if (!query) {
            queryInput.focus();
            return;
        }

        running = true;
        runBtn.disabled = true;
        runBtnText.textContent = '리서치 진행 중...';
        resetUI();
        setPhase('explore', '질문 분석 및 검색 각도 설계 중...');

        try {
            const response = await fetch('/api/research', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query }),
            });

            if (!response.ok || !response.body) {
                const errJson = await response.json().catch(() => ({}));
                throw new Error(errJson.error || `서버 오류 (${response.status})`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let renderThrottle = null;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                const chunks = buffer.split('\n\n');
                buffer = chunks.pop();

                for (const chunk of chunks) {
                    const lines = chunk.split('\n');
                    let event = 'message';
                    let data = '';
                    for (const line of lines) {
                        if (line.startsWith('event: ')) event = line.slice(7).trim();
                        if (line.startsWith('data: ')) data = line.slice(6);
                    }
                    if (!data) continue;

                    let payload;
                    try {
                        payload = JSON.parse(data);
                    } catch {
                        continue;
                    }

                    if (event === 'phase') {
                        setPhase(payload.phase, payload.message);
                    } else if (event === 'source') {
                        addSource(payload.title, payload.url);
                    } else if (event === 'token') {
                        reportMarkdown += payload.text;
                        if (!renderThrottle) {
                            renderThrottle = requestAnimationFrame(() => {
                                renderReport();
                                renderThrottle = null;
                            });
                        }
                    } else if (event === 'error') {
                        throw new Error(payload.message);
                    } else if (event === 'done') {
                        setPhase('done', '리서치 완료');
                        renderReport();
                    }
                }
            }
        } catch (err) {
            errorBox.hidden = false;
            errorBox.textContent = `오류: ${err.message}`;
        } finally {
            running = false;
            runBtn.disabled = false;
            runBtnText.textContent = '리서치 시작';
        }
    }
});
