// 부린이 경매 부트캠프 - 프론트엔드 로직
;(function () {
  'use strict'

  const state = {
    currentPropertyId: null,
    currentAnalysis: null,
    chatHistory: [], // { role: 'user'|'bot', text }
    rightsChart: null,
    dividendChart: null,
  }

  const RECOMMENDED_QUESTIONS = [
    '이 물건의 위험도는?',
    '말소기준권리가 뭔가요?',
    '배당을 받을 수 있을까?',
    '명도가 가능할까?',
    '실투자금은 얼마나 될까?',
    '입찰해야 할까?',
  ]

  function formatWon(n) {
    if (n === null || n === undefined) return '-'
    const eok = Math.floor(n / 100000000)
    const man = Math.floor((n % 100000000) / 10000)
    const parts = []
    if (eok > 0) parts.push(eok + '억')
    if (man > 0) parts.push(man.toLocaleString() + '만원')
    if (parts.length === 0) parts.push(n.toLocaleString() + '원')
    return parts.join(' ')
  }

  function escapeHtml(str) {
    const div = document.createElement('div')
    div.textContent = str
    return div.innerHTML
  }

  // ------------------------------------------------------------------
  // 레이아웃 렌더링
  // ------------------------------------------------------------------
  function renderLayout() {
    const app = document.getElementById('app')
    app.innerHTML = `
      <div class="min-h-screen flex flex-col">
        <header class="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between sticky top-0 z-20">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white text-xl">
              <i class="fas fa-gavel"></i>
            </div>
            <div>
              <h1 class="text-lg font-bold text-slate-800">부린이 경매 부트캠프</h1>
              <p class="text-xs text-slate-500">초보자를 위한 실전 경매 권리분석 학습 플랫폼</p>
            </div>
          </div>
          <div class="hidden sm:flex items-center gap-2 text-xs text-slate-400">
            <i class="fas fa-info-circle"></i>
            <span>본 플랫폼은 교육 목적이며 법적 자문을 대체하지 않습니다</span>
          </div>
        </header>

        <main class="flex-1 flex gap-4 p-4 max-w-[1600px] w-full mx-auto overflow-x-auto">
          <section id="left-panel" class="flex-[3] min-w-[420px] space-y-4"></section>
          <section id="right-panel" class="flex-[2] min-w-[340px]"></section>
        </main>
      </div>
    `
    renderLeftPanel()
    renderChatPanel()
  }

  // ------------------------------------------------------------------
  // 좌측 패널: 검색 + 물건목록 + 분석결과
  // ------------------------------------------------------------------
  function renderLeftPanel() {
    const left = document.getElementById('left-panel')
    left.innerHTML = `
      <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5">
        <div class="flex items-center justify-between mb-3">
          <h2 class="font-bold text-slate-800 flex items-center gap-2">
            <i class="fas fa-search text-indigo-600"></i> 물건 검색
          </h2>
          <button id="open-register-btn" class="text-xs font-semibold text-indigo-600 border border-indigo-200 hover:bg-indigo-50 px-3 py-1.5 rounded-lg whitespace-nowrap">
            <i class="fas fa-plus mr-1"></i>새 물건 등록
          </button>
        </div>
        <div class="flex gap-2">
          <input id="search-input" type="text" placeholder="물건번호 또는 주소 입력 (예: 2024타경100001)"
            class="flex-1 border border-slate-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <button id="search-btn" class="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap">
            <i class="fas fa-search mr-1"></i> 검색
          </button>
        </div>
        <div id="property-list" class="mt-4 space-y-2 max-h-64 overflow-y-auto scroll-thin"></div>
      </div>

      <div id="analysis-container"></div>
      <div id="register-modal-root"></div>
    `

    document.getElementById('search-btn').addEventListener('click', doSearch)
    document.getElementById('search-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doSearch()
    })
    document.getElementById('open-register-btn').addEventListener('click', openRegisterModal)

    loadPropertyList('')
  }

  // ------------------------------------------------------------------
  // 새 물건 등록 모달
  // ------------------------------------------------------------------
  let rightRowCount = 0

  function rightRowTemplate(idx) {
    return `
      <div class="right-row grid grid-cols-12 gap-1.5 items-center" data-idx="${idx}">
        <select class="right-type col-span-3 border border-slate-300 rounded-lg px-2 py-2 text-xs">
          <option value="저당권">저당권</option>
          <option value="전세권">전세권</option>
          <option value="임차권">임차권</option>
          <option value="가압류">가압류</option>
          <option value="가처분">가처분</option>
          <option value="기타">기타</option>
        </select>
        <input type="number" class="right-priority col-span-1 border border-slate-300 rounded-lg px-1 py-2 text-xs text-center" placeholder="순위" value="${idx + 1}" min="1" />
        <input type="text" class="right-creditor col-span-3 border border-slate-300 rounded-lg px-2 py-2 text-xs" placeholder="채권자" />
        <input type="number" class="right-amount col-span-3 border border-slate-300 rounded-lg px-2 py-2 text-xs" placeholder="금액(원)" />
        <button type="button" class="remove-right-row col-span-2 text-red-400 hover:text-red-600 text-xs">
          <i class="fas fa-trash"></i> 삭제
        </button>
      </div>
    `
  }

  function openRegisterModal() {
    rightRowCount = 0
    const root = document.getElementById('register-modal-root')
    root.innerHTML = `
      <div id="register-modal-overlay" class="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-4">
        <div class="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto scroll-thin">
          <div class="px-6 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white rounded-t-2xl">
            <h3 class="font-bold text-slate-800"><i class="fas fa-plus-circle text-indigo-600 mr-1"></i> 새 물건 등록</h3>
            <button id="close-register-modal" class="text-slate-400 hover:text-slate-600 text-lg">&times;</button>
          </div>
          <div class="p-6 space-y-4">
            <p class="text-xs text-slate-400 bg-slate-50 rounded-lg p-3">
              <i class="fas fa-info-circle mr-1"></i>
              경매마당, 대법원경매정보 등에서 확인한 물건 정보를 아래에 직접 입력해주세요. 입력한 값을 바탕으로 권리분석·배당·위험도가 자동 계산됩니다.
            </p>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="text-xs text-slate-500">물건번호 *</label>
                <input id="reg-propertyId" type="text" placeholder="예: 2024타경200001" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="text-xs text-slate-500">건물종류</label>
                <select id="reg-buildingType" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm">
                  <option value="아파트">아파트</option>
                  <option value="빌라">빌라</option>
                  <option value="오피스텔">오피스텔</option>
                  <option value="상가">상가</option>
                  <option value="토지">토지</option>
                  <option value="기타">기타</option>
                </select>
              </div>
            </div>

            <div>
              <label class="text-xs text-slate-500">주소 *</label>
              <input id="reg-address" type="text" placeholder="예: 서울시 강남구 강남대로 123, 101동 505호" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="text-xs text-slate-500">면적</label>
                <input id="reg-area" type="text" placeholder="예: 59.5㎡" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="text-xs text-slate-500">관할법원</label>
                <input id="reg-court" type="text" placeholder="예: 서울중앙지방법원" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
            </div>

            <div class="grid grid-cols-3 gap-3">
              <div>
                <label class="text-xs text-slate-500">감정가(원) *</label>
                <input id="reg-appraisalPrice" type="number" placeholder="500000000" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="text-xs text-slate-500">낙찰가율(%)</label>
                <input id="reg-appraisalRatio" type="number" placeholder="60" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="text-xs text-slate-500">경매 예정일시</label>
                <input id="reg-auctionDatetime" type="datetime-local" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
            </div>

            <div class="border-t border-slate-200 pt-4">
              <div class="flex items-center justify-between mb-2">
                <label class="text-sm font-semibold text-slate-700">
                  <i class="fas fa-file-contract text-indigo-600 mr-1"></i>등기부등본 을구 권리 (선택 입력)
                </label>
                <button type="button" id="add-right-row" class="text-xs font-semibold text-indigo-600 border border-indigo-200 hover:bg-indigo-50 px-2.5 py-1 rounded-lg">
                  <i class="fas fa-plus mr-1"></i>권리 추가
                </button>
              </div>
              <p class="text-[11px] text-slate-400 mb-2">우선순위(등기순서)가 빠를수록 작은 숫자를 입력하세요. 저당권/가압류/가처분 중 가장 빠른 것이 말소기준권리로 자동 판별됩니다.</p>
              <div id="right-rows" class="space-y-2"></div>
            </div>

            <div id="register-error" class="hidden text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg p-3"></div>

            <div class="flex justify-end gap-2 pt-2">
              <button id="cancel-register" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-500 hover:bg-slate-100">취소</button>
              <button id="submit-register" class="px-5 py-2 rounded-lg text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">
                <i class="fas fa-check mr-1"></i>등록하고 분석하기
              </button>
            </div>
          </div>
        </div>
      </div>
    `

    document.getElementById('close-register-modal').addEventListener('click', closeRegisterModal)
    document.getElementById('cancel-register').addEventListener('click', closeRegisterModal)
    document.getElementById('register-modal-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'register-modal-overlay') closeRegisterModal()
    })
    document.getElementById('add-right-row').addEventListener('click', () => addRightRow())
    document.getElementById('submit-register').addEventListener('click', submitRegister)

    // 기본으로 권리 1행 추가
    addRightRow()
  }

  function addRightRow() {
    const container = document.getElementById('right-rows')
    const idx = rightRowCount++
    const wrap = document.createElement('div')
    wrap.innerHTML = rightRowTemplate(idx)
    const rowEl = wrap.firstElementChild
    container.appendChild(rowEl)
    rowEl.querySelector('.remove-right-row').addEventListener('click', () => rowEl.remove())
  }

  function closeRegisterModal() {
    document.getElementById('register-modal-root').innerHTML = ''
  }

  async function submitRegister() {
    const errorEl = document.getElementById('register-error')
    errorEl.classList.add('hidden')

    const propertyId = document.getElementById('reg-propertyId').value.trim()
    const address = document.getElementById('reg-address').value.trim()
    const buildingType = document.getElementById('reg-buildingType').value
    const area = document.getElementById('reg-area').value.trim()
    const court = document.getElementById('reg-court').value.trim()
    const auctionDatetime = document.getElementById('reg-auctionDatetime').value
    const appraisalPrice = parseInt(document.getElementById('reg-appraisalPrice').value, 10)
    const ratioInput = parseFloat(document.getElementById('reg-appraisalRatio').value)
    const appraisalRatio = !isNaN(ratioInput) && ratioInput > 0 ? ratioInput / 100 : 0.6

    if (!propertyId || !address || !appraisalPrice) {
      errorEl.textContent = '물건번호, 주소, 감정가는 필수 입력 항목입니다.'
      errorEl.classList.remove('hidden')
      return
    }

    const rights = []
    document.querySelectorAll('#right-rows .right-row').forEach((row) => {
      const rightType = row.querySelector('.right-type').value
      const priority = parseInt(row.querySelector('.right-priority').value, 10)
      const creditor = row.querySelector('.right-creditor').value.trim()
      const amount = parseInt(row.querySelector('.right-amount').value, 10)
      if (rightType && priority && amount) {
        rights.push({ rightType, priority, creditor, amount })
      }
    })

    const payload = {
      propertyId,
      address,
      buildingType,
      area: area || undefined,
      court: court || undefined,
      auctionDatetime: auctionDatetime || undefined,
      appraisalPrice,
      appraisalRatio,
      rights,
    }

    const submitBtn = document.getElementById('submit-register')
    submitBtn.disabled = true
    submitBtn.innerHTML = '<div class="spinner" style="width:16px;height:16px;border-width:2px;display:inline-block;"></div>'

    try {
      await axios.post('/api/properties', payload)
      closeRegisterModal()
      await loadPropertyList('')
      selectProperty(propertyId)
    } catch (e) {
      const msg = e.response?.data?.message || '등록 중 오류가 발생했습니다.'
      errorEl.textContent = msg
      errorEl.classList.remove('hidden')
      submitBtn.disabled = false
      submitBtn.innerHTML = '<i class="fas fa-check mr-1"></i>등록하고 분석하기'
    }
  }

  async function loadPropertyList(query) {
    const listEl = document.getElementById('property-list')
    listEl.innerHTML = `<div class="flex justify-center py-4"><div class="spinner"></div></div>`
    try {
      const res = await axios.get('/api/properties/search', { params: { query } })
      const properties = res.data.data || []
      if (properties.length === 0) {
        listEl.innerHTML = `<p class="text-sm text-slate-400 text-center py-4">검색 결과가 없습니다.</p>`
        return
      }
      listEl.innerHTML = properties
        .map(
          (p) => `
        <div class="property-card border border-slate-200 rounded-xl p-3 ${
          p.property_id === state.currentPropertyId ? 'active' : ''
        }" data-id="${p.property_id}">
          <div class="flex justify-between items-start">
            <div>
              <p class="font-semibold text-sm text-slate-800">${escapeHtml(p.property_id)} <span class="text-xs font-normal text-slate-400">· ${escapeHtml(p.building_type)}</span></p>
              <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(p.address)}</p>
            </div>
          </div>
          <div class="flex justify-between items-center mt-2 text-xs text-slate-500">
            <span>감정가 ${formatWon(p.appraisal_price)}</span>
            <span>낙찰가율 ${(p.appraisal_ratio * 100).toFixed(0)}%</span>
          </div>
        </div>
      `
        )
        .join('')

      listEl.querySelectorAll('.property-card').forEach((card) => {
        card.addEventListener('click', () => selectProperty(card.dataset.id))
      })
    } catch (e) {
      listEl.innerHTML = `<p class="text-sm text-red-500 text-center py-4">검색 중 오류가 발생했습니다.</p>`
    }
  }

  function doSearch() {
    const query = document.getElementById('search-input').value.trim()
    loadPropertyList(query)
  }

  async function selectProperty(propertyId) {
    state.currentPropertyId = propertyId
    // 물건 리스트 active 표시 갱신
    document.querySelectorAll('.property-card').forEach((c) => {
      c.classList.toggle('active', c.dataset.id === propertyId)
    })

    const container = document.getElementById('analysis-container')
    container.innerHTML = `<div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-10 flex justify-center"><div class="spinner"></div></div>`

    try {
      const res = await axios.get('/api/properties/' + encodeURIComponent(propertyId))
      state.currentAnalysis = res.data.data
      renderAnalysis(state.currentAnalysis)

      // 챗봇에 물건 선택 알림 메시지
      addChatMessage('bot', `"${propertyId}" 물건을 선택했어요! 무엇이든 물어보세요. 예: "이 물건의 위험도는?"`)
      renderFollowups(RECOMMENDED_QUESTIONS)
    } catch (e) {
      container.innerHTML = `<div class="bg-white rounded-2xl shadow-sm border border-red-200 p-6 text-red-500 text-sm">물건 정보를 불러오는 중 오류가 발생했습니다.</div>`
    }
  }

  const RISK_LEVEL_CLASS = { safe: 'safe', caution: 'caution', danger: 'danger' }

  function renderAnalysis(analysis) {
    const { property, rights, malso_kijun_right, dividend, risk, investment } = analysis
    const container = document.getElementById('analysis-container')

    container.innerHTML = `
      <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 space-y-4">
        <!-- 기본정보 -->
        <div>
          <div class="flex items-center justify-between flex-wrap gap-2">
            <h3 class="font-bold text-slate-800 text-base">${escapeHtml(property.address)}</h3>
            <span class="risk-badge ${RISK_LEVEL_CLASS[risk.risk_level]}">${risk.risk_label}</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-xs">
            <div class="bg-slate-50 rounded-lg p-2.5">
              <p class="text-slate-400">감정가</p>
              <p class="font-semibold text-slate-700">${formatWon(property.appraisal_price)}</p>
            </div>
            <div class="bg-slate-50 rounded-lg p-2.5">
              <p class="text-slate-400">낙찰가율</p>
              <p class="font-semibold text-slate-700">${(property.appraisal_ratio * 100).toFixed(0)}%</p>
            </div>
            <div class="bg-slate-50 rounded-lg p-2.5">
              <p class="text-slate-400">예상 낙찰가</p>
              <p class="font-semibold text-slate-700">${formatWon(property.expected_auction_price)}</p>
            </div>
            <div class="bg-slate-50 rounded-lg p-2.5">
              <p class="text-slate-400">관할법원</p>
              <p class="font-semibold text-slate-700">${escapeHtml(property.court || '-')}</p>
            </div>
          </div>
        </div>

        <!-- 탭 -->
        <div class="border-b border-slate-200 flex gap-1 text-sm">
          <button class="tab-btn px-4 py-2 font-semibold border-b-2 border-indigo-600 text-indigo-600" data-tab="rights">권리분석</button>
          <button class="tab-btn px-4 py-2 font-semibold border-b-2 border-transparent text-slate-400" data-tab="dividend">배당계산</button>
          <button class="tab-btn px-4 py-2 font-semibold border-b-2 border-transparent text-slate-400" data-tab="investment">실투자금</button>
        </div>

        <div id="tab-rights" class="tab-content"></div>
        <div id="tab-dividend" class="tab-content hidden"></div>
        <div id="tab-investment" class="tab-content hidden"></div>
      </div>
    `

    container.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab))
    })

    renderRightsTab(rights, malso_kijun_right)
    renderDividendTab(dividend, property)
    renderInvestmentTab(investment)
    switchTab('rights')
  }

  function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const active = b.dataset.tab === tab
      b.classList.toggle('border-indigo-600', active)
      b.classList.toggle('text-indigo-600', active)
      b.classList.toggle('border-transparent', !active)
      b.classList.toggle('text-slate-400', !active)
    })
    document.querySelectorAll('.tab-content').forEach((el) => {
      el.classList.toggle('hidden', el.id !== 'tab-' + tab)
    })
    // 차트는 보일 때 다시 그려야 크기가 맞음
    if (tab === 'rights' && state.currentAnalysis) {
      drawRightsChart(state.currentAnalysis.rights)
    }
    if (tab === 'dividend' && state.currentAnalysis) {
      drawDividendChart(state.currentAnalysis.dividend)
    }
  }

  const RIGHT_TYPE_COLOR = {
    저당권: '#dc2626',
    전세권: '#ca8a04',
    임차권: '#ca8a04',
    가압류: '#b91c1c',
    가처분: '#b91c1c',
    기타: '#64748b',
  }

  function renderRightsTab(rights, malsoKijun) {
    const el = document.getElementById('tab-rights')
    if (!rights || rights.length === 0) {
      el.innerHTML = `<p class="text-sm text-slate-400 py-6 text-center">등록된 권리가 없습니다.</p>`
      return
    }

    const cards = rights
      .map((r) => {
        const cardClass = r.is_assumed ? 'assumed' : r.is_malso_kijun ? 'malso-kijun' : ''
        const tags = []
        if (r.is_malso_kijun) tags.push('<span class="text-[10px] bg-indigo-600 text-white px-2 py-0.5 rounded-full">말소기준권리</span>')
        if (r.is_assumed) tags.push('<span class="text-[10px] bg-red-600 text-white px-2 py-0.5 rounded-full">낙찰자 인수</span>')
        if (!r.is_assumed && !r.is_malso_kijun) tags.push('<span class="text-[10px] bg-slate-400 text-white px-2 py-0.5 rounded-full">소멸</span>')

        return `
        <div class="right-card ${cardClass} rounded-lg p-3 border border-slate-200">
          <div class="flex justify-between items-start">
            <div>
              <p class="font-semibold text-sm text-slate-800">${r.priority}순위 ${escapeHtml(r.right_type)}</p>
              <p class="text-xs text-slate-500">${escapeHtml(r.creditor || '')} · ${escapeHtml(r.registration_date || '')}</p>
            </div>
            <p class="font-semibold text-sm text-slate-700">${formatWon(r.amount)}</p>
          </div>
          <div class="mt-2 flex gap-1 flex-wrap">${tags.join('')}</div>
          ${r.notes ? `<p class="text-xs text-slate-400 mt-1.5"><i class="fas fa-sticky-note mr-1"></i>${escapeHtml(r.notes)}</p>` : ''}
        </div>
      `
      })
      .join('')

    el.innerHTML = `
      <div class="grid md:grid-cols-2 gap-4 mt-3">
        <div class="space-y-2 max-h-80 overflow-y-auto scroll-thin pr-1">${cards}</div>
        <div>
          <p class="text-xs text-slate-400 mb-2 text-center">권리 우선순위 시각화 (금액 비교)</p>
          <canvas id="rights-chart" height="220"></canvas>
        </div>
      </div>
      <div class="mt-3 bg-indigo-50 border border-indigo-100 rounded-lg p-3 text-xs text-indigo-700">
        <i class="fas fa-lightbulb mr-1"></i>
        말소기준권리(${malsoKijun ? malsoKijun.priority + '순위 ' + malsoKijun.right_type : '-'}) 보다 뒤에 설정된 권리는 경매로 소멸되고, 그보다 먼저 설정된 전세권·임차권은 낙찰자가 인수해야 합니다.
      </div>
    `

    drawRightsChart(rights)
  }

  function drawRightsChart(rights) {
    const canvas = document.getElementById('rights-chart')
    if (!canvas) return
    if (state.rightsChart) {
      state.rightsChart.destroy()
    }
    const sorted = [...rights].sort((a, b) => a.priority - b.priority)
    state.rightsChart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: sorted.map((r) => `${r.priority}순위 ${r.right_type}`),
        datasets: [
          {
            label: '금액',
            data: sorted.map((r) => r.amount),
            backgroundColor: sorted.map((r) =>
              r.is_assumed ? '#dc2626' : RIGHT_TYPE_COLOR[r.right_type] || '#64748b'
            ),
            borderRadius: 6,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => formatWon(ctx.parsed.x),
            },
          },
        },
        scales: {
          x: {
            ticks: {
              callback: (v) => (v >= 100000000 ? v / 100000000 + '억' : v / 10000 + '만'),
            },
          },
        },
      },
    })
  }

  function renderDividendTab(dividend, property) {
    const el = document.getElementById('tab-dividend')
    const rows = dividend.dividends
      .map(
        (d) => `
      <tr class="border-b border-slate-100">
        <td class="py-2 px-2 text-sm">${d.rank}</td>
        <td class="py-2 px-2 text-sm">${escapeHtml(d.right_type)}</td>
        <td class="py-2 px-2 text-sm">${escapeHtml(d.creditor)}</td>
        <td class="py-2 px-2 text-sm text-right">${formatWon(d.claim_amount)}</td>
        <td class="py-2 px-2 text-sm text-right font-semibold ${
          d.dividend_amount >= d.claim_amount ? 'text-green-600' : 'text-red-500'
        }">${formatWon(d.dividend_amount)}</td>
        <td class="py-2 px-2 text-sm text-right">${(d.ratio * 100).toFixed(0)}%</td>
      </tr>
    `
      )
      .join('')

    el.innerHTML = `
      <div class="mt-3 flex flex-wrap gap-2 items-center">
        <label class="text-xs text-slate-500">낙찰가 시뮬레이션:</label>
        <input id="sim-auction-price" type="number" value="${property.expected_auction_price}"
          class="border border-slate-300 rounded-lg px-3 py-1.5 text-sm w-40 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <button id="sim-btn" class="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-lg text-xs font-semibold">
          <i class="fas fa-calculator mr-1"></i>재계산
        </button>
      </div>

      <div class="grid md:grid-cols-2 gap-4 mt-3">
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead>
              <tr class="text-xs text-slate-400 border-b border-slate-200">
                <th class="py-1.5 px-2 text-left">순위</th>
                <th class="py-1.5 px-2 text-left">권리</th>
                <th class="py-1.5 px-2 text-left">채권자</th>
                <th class="py-1.5 px-2 text-right">청구액</th>
                <th class="py-1.5 px-2 text-right">배당액</th>
                <th class="py-1.5 px-2 text-right">배당율</th>
              </tr>
            </thead>
            <tbody id="dividend-rows">${rows}</tbody>
          </table>
          <div class="mt-2 text-xs text-slate-500 flex justify-between px-2">
            <span>총 배당액: ${formatWon(dividend.total_dividend_amount)}</span>
            <span>잔여액: ${formatWon(dividend.remaining_amount)}</span>
          </div>
        </div>
        <div>
          <p class="text-xs text-slate-400 mb-2 text-center">배당 흐름 시각화</p>
          <canvas id="dividend-chart" height="220"></canvas>
        </div>
      </div>
    `

    document.getElementById('sim-btn').addEventListener('click', () => runDividendSimulation(property.property_id))
    drawDividendChart(dividend)
  }

  function drawDividendChart(dividend) {
    const canvas = document.getElementById('dividend-chart')
    if (!canvas) return
    if (state.dividendChart) {
      state.dividendChart.destroy()
    }
    state.dividendChart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: dividend.dividends.map((d) => `${d.rank}. ${d.right_type}`),
        datasets: [
          { label: '청구액', data: dividend.dividends.map((d) => d.claim_amount), backgroundColor: '#cbd5e1', borderRadius: 6 },
          { label: '배당액', data: dividend.dividends.map((d) => d.dividend_amount), backgroundColor: '#4f46e5', borderRadius: 6 },
        ],
      },
      options: {
        responsive: true,
        plugins: {
          tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${formatWon(ctx.parsed.y)}` } },
        },
        scales: {
          y: { ticks: { callback: (v) => (v >= 100000000 ? v / 100000000 + '억' : v / 10000 + '만') } },
        },
      },
    })
  }

  async function runDividendSimulation(propertyId) {
    const price = parseInt(document.getElementById('sim-auction-price').value, 10)
    if (!price || price <= 0) return
    try {
      const res = await axios.post(`/api/properties/${encodeURIComponent(propertyId)}/simulate-dividend`, {
        auctionPrice: price,
      })
      const { dividend, investment } = res.data.data
      renderDividendTab(dividend, { ...state.currentAnalysis.property, expected_auction_price: price })
      renderInvestmentTab(investment)
      switchTab('dividend')
    } catch (e) {
      alert('시뮬레이션 중 오류가 발생했습니다.')
    }
  }

  function renderInvestmentTab(investment) {
    const el = document.getElementById('tab-investment')
    const rows = [
      ['예상 낙찰가', investment.auction_price],
      ['인수 권리 금액', investment.assumed_rights_amount],
      ['명도비용(추정)', investment.eviction_cost],
      ['등기비용', investment.registration_cost],
      ['중개수수료', investment.brokerage_fee],
      ['리모델링 예비비', investment.remodeling_reserve],
    ]
    el.innerHTML = `
      <div class="mt-3 space-y-1.5">
        ${rows
          .map(
            ([label, val]) => `
          <div class="flex justify-between text-sm py-1.5 border-b border-slate-100">
            <span class="text-slate-500">${label}</span>
            <span class="font-medium text-slate-700">${formatWon(val)}</span>
          </div>`
          )
          .join('')}
        <div class="flex justify-between items-center pt-3 mt-2">
          <span class="font-bold text-slate-800">총 예상 소요자금</span>
          <span class="font-bold text-lg text-indigo-600">${formatWon(investment.total_investment)}</span>
        </div>
      </div>
      <div class="mt-3 bg-amber-50 border border-amber-100 rounded-lg p-3 text-xs text-amber-700">
        <i class="fas fa-exclamation-triangle mr-1"></i>
        실제로는 대출 가능 여부, 취득세, 명도 협상 결과에 따라 달라질 수 있습니다. 참고용으로만 활용하세요.
      </div>
    `
  }

  // ------------------------------------------------------------------
  // 우측 패널: 챗봇
  // ------------------------------------------------------------------
  function renderChatPanel() {
    const right = document.getElementById('right-panel')
    right.innerHTML = `
      <div class="bg-white rounded-2xl shadow-sm border border-slate-200 flex flex-col h-[calc(100vh-7rem)] sticky top-20">
        <div class="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <div class="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600">
            <i class="fas fa-robot"></i>
          </div>
          <div>
            <p class="font-bold text-sm text-slate-800">소크라 <span class="font-normal text-slate-400">· 경매 튜터봇</span></p>
            <p class="text-[11px] text-slate-400">스스로 깨닫는 권리분석 학습</p>
          </div>
        </div>

        <div id="chat-messages" class="flex-1 overflow-y-auto scroll-thin p-4 space-y-3"></div>

        <div id="followup-container" class="px-4 pb-2 flex flex-wrap gap-1.5"></div>

        <div class="p-3 border-t border-slate-200">
          <div class="flex gap-2">
            <input id="chat-input" type="text" placeholder="궁금한 점을 물어보세요..."
              class="flex-1 border border-slate-300 rounded-full px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            <button id="chat-send-btn" class="w-10 h-10 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center flex-shrink-0">
              <i class="fas fa-paper-plane"></i>
            </button>
          </div>
        </div>
      </div>
    `

    document.getElementById('chat-send-btn').addEventListener('click', sendChat)
    document.getElementById('chat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendChat()
    })

    addChatMessage(
      'bot',
      '안녕하세요! 👋 저는 부린이 경매 부트캠프의 튜터봇 **소크라**예요.\n\n좌측에서 물건을 검색하고 선택하면, 그 물건에 대해 무엇이든 물어보실 수 있어요.\n\n정답을 바로 알려드리기보다, 스스로 생각해보실 수 있도록 힌트와 함께 설명해드릴게요! 😊\n\n💡 물건을 선택하지 않아도 "전세권이란?", "임차권이란?", "공매란?", "낙찰가란?", "사건번호란?", "신호등 기준이 뭔가요?" 같은 개념 질문은 바로 답해드려요!'
    )
    renderFollowups(['전세권이란?', '공매와 경매의 차이는?', '2024타경100001', '2024타경100002'])
  }

  function addChatMessage(role, text) {
    state.chatHistory.push({ role, text })
    const messages = document.getElementById('chat-messages')
    const wrap = document.createElement('div')
    wrap.className = `flex ${role === 'user' ? 'justify-end' : 'justify-start'}`
    wrap.innerHTML = `<div class="chat-bubble ${role === 'user' ? 'user' : 'bot'} px-4 py-2.5 text-sm">${escapeHtml(
      text
    ).replace(/\n/g, '<br/>')}</div>`
    messages.appendChild(wrap)
    messages.scrollTop = messages.scrollHeight
  }

  function renderFollowups(list) {
    const container = document.getElementById('followup-container')
    container.innerHTML = list
      .map(
        (q) =>
          `<button class="followup-btn text-xs border border-indigo-200 text-indigo-600 rounded-full px-3 py-1.5" data-q="${escapeHtml(
            q
          )}">${escapeHtml(q)}</button>`
      )
      .join('')
    container.querySelectorAll('.followup-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        // 물건번호 형식의 추천어는 검색으로 처리
        if (/^\d{4}타경/.test(btn.dataset.q)) {
          document.getElementById('search-input').value = btn.dataset.q
          selectProperty(btn.dataset.q)
        } else {
          document.getElementById('chat-input').value = btn.dataset.q
          sendChat()
        }
      })
    })
  }

  async function sendChat() {
    const input = document.getElementById('chat-input')
    const question = input.value.trim()
    if (!question) return
    addChatMessage('user', question)
    input.value = ''
    renderFollowups([])

    const messages = document.getElementById('chat-messages')
    const loadingWrap = document.createElement('div')
    loadingWrap.className = 'flex justify-start'
    loadingWrap.id = 'chat-loading'
    loadingWrap.innerHTML = `<div class="chat-bubble bot px-4 py-2.5"><div class="spinner" style="width:16px;height:16px;border-width:2px;"></div></div>`
    messages.appendChild(loadingWrap)
    messages.scrollTop = messages.scrollHeight

    try {
      const res = await axios.post('/api/chatbot/ask', {
        propertyId: state.currentPropertyId,
        question,
      })
      document.getElementById('chat-loading')?.remove()
      const { answer, followupQuestions } = res.data.data
      addChatMessage('bot', answer)
      renderFollowups(followupQuestions || RECOMMENDED_QUESTIONS)
    } catch (e) {
      document.getElementById('chat-loading')?.remove()
      addChatMessage('bot', '죄송해요, 답변 중 오류가 발생했습니다. 다시 시도해주세요.')
    }
  }

  // ------------------------------------------------------------------
  // 초기화
  // ------------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', renderLayout)
})()
