require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.ANTHROPIC_API_KEY) {
    console.warn('[경고] ANTHROPIC_API_KEY가 설정되지 않았습니다. .env 파일을 확인하세요.');
}

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

const SYSTEM_PROMPT = `당신은 투자 리서치 전문 AI 애널리스트입니다. 사용자의 질문(인물의 매도/매수 발언, 시장 이벤트, 투자 논쟁 등)에 대해
실제 웹 검색을 통해 사실을 확인하고, 찬반 의견을 균형 있게 수집하여 한국어로 심층 분석 리포트를 작성합니다.

리포트는 다음 구조를 따르세요:
1. 핵심 인물/이벤트 확인 (누가, 언제, 무엇을 했는지)
2. 제시된 핵심 논거 (번호를 매겨 정리)
3. 반박/옹호 의견 (실명 인용 포함)
4. 투자자 관점의 실행 전략 (구체적인 행동 지침)
5. 출처 목록 (마크다운 링크)

규칙:
- 반드시 web_search 툴을 사용해 최신 정보를 검색하고 검증할 것
- 추측이 아닌 검색으로 확인된 사실만 서술할 것
- 한쪽 편향 없이 찬반 양측 시각을 모두 제시할 것
- 마크다운 형식(##, **, -, 표)으로 가독성 있게 작성할 것
- 마지막에 "투자 조언이 아니며 투자 책임은 본인에게 있다"는 안내 문구를 포함할 것`;

app.post('/api/research', async (req, res) => {
    const { query } = req.body || {};

    if (!query || typeof query !== 'string' || !query.trim()) {
        return res.status(400).json({ error: 'query가 필요합니다.' });
    }

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
    });

    const send = (event, data) => {
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    const sentSources = new Set();
    let searchCount = 0;
    let sawText = false;

    try {
        send('phase', { phase: 'explore', message: '질문 분석 및 검색 각도 설계 중...' });

        const stream = anthropic.messages.stream({
            model: 'claude-sonnet-4-6',
            max_tokens: 8000,
            system: SYSTEM_PROMPT,
            tools: [
                {
                    type: 'web_search_20250305',
                    name: 'web_search',
                    max_uses: 8,
                },
            ],
            messages: [{ role: 'user', content: query.trim() }],
        });

        stream.on('streamEvent', (event) => {
            if (event.type === 'content_block_start') {
                const block = event.content_block;
                if (block?.type === 'server_tool_use' && block.name === 'web_search') {
                    searchCount += 1;
                    send('phase', {
                        phase: 'search',
                        message: `웹 검색 실행 중... (${searchCount}건)`,
                    });
                } else if (block?.type === 'web_search_tool_result') {
                    send('phase', { phase: 'fetch', message: '검색 결과 수집 및 검증 중...' });
                    const results = Array.isArray(block.content) ? block.content : [];
                    results.forEach((item) => {
                        if (item?.url && !sentSources.has(item.url)) {
                            sentSources.add(item.url);
                            send('source', { title: item.title || item.url, url: item.url });
                        }
                    });
                }
            } else if (event.type === 'content_block_delta') {
                if (event.delta?.type === 'text_delta') {
                    if (!sawText) {
                        sawText = true;
                        send('phase', { phase: 'synthesize', message: '리포트 합성 중...' });
                    }
                    send('token', { text: event.delta.text });
                }
            }
        });

        await stream.finalMessage();
        send('phase', { phase: 'done', message: '완료' });
        send('done', {});
    } catch (err) {
        console.error('리서치 처리 오류:', err);
        send('error', { message: err.message || '알 수 없는 오류가 발생했습니다.' });
    } finally {
        res.end();
    }
});

app.listen(PORT, () => {
    console.log(`AMKN Lab 리서치 서버가 http://localhost:${PORT} 에서 실행 중입니다.`);
});
