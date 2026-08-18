// 부린이 경매 부트캠프 - 프론트엔드 로직
;(function () {
  'use strict'

  const state = {
    currentView: 'search', // 'search' | 'academy' | 'case-study'
    currentPropertyId: null,
    currentAnalysis: null,
    chatHistory: [], // { role: 'user'|'bot', text }
    rightsChart: null,
    dividendChart: null,
    currentAcademyModuleId: null,
    caseStudyFilters: { risk: '', source: '' },
  }

  const ACADEMY_PROGRESS_KEY = 'socra_academy_progress_v1'

  function getAcademyProgress() {
    try {
      return JSON.parse(localStorage.getItem(ACADEMY_PROGRESS_KEY) || '{}')
    } catch (e) {
      return {}
    }
  }

  function setAcademyModuleDone(moduleId, done) {
    const progress = getAcademyProgress()
    if (done) progress[moduleId] = true
    else delete progress[moduleId]
    localStorage.setItem(ACADEMY_PROGRESS_KEY, JSON.stringify(progress))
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
  const NAV_ITEMS = [
    { id: 'search', label: '물건검색·분석', icon: 'fa-search' },
    { id: 'academy', label: '아카데미', icon: 'fa-graduation-cap' },
    { id: 'case-study', label: '실전사례학습', icon: 'fa-folder-open' },
  ]

  function renderLayout() {
    const app = document.getElementById('app')
    app.innerHTML = `
      <div class="min-h-screen flex flex-col">
        <header class="bg-white border-b border-slate-200 px-3 sm:px-6 py-3 sm:py-4 flex items-center justify-between sticky top-0 z-20 flex-wrap gap-2 sm:gap-3">
          <div class="flex items-center gap-2 sm:gap-3">
            <div class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white text-lg sm:text-xl flex-shrink-0">
              <i class="fas fa-gavel"></i>
            </div>
            <div class="min-w-0">
              <h1 class="text-sm sm:text-lg font-bold text-slate-800 truncate">부린이 경매 부트캠프</h1>
              <p class="hidden sm:block text-xs text-slate-500">초보자를 위한 실전 경매 권리분석 학습 플랫폼</p>
            </div>
          </div>
          <nav id="main-nav" class="flex items-center gap-1 bg-slate-100 rounded-xl p-1 order-3 sm:order-none w-full sm:w-auto overflow-x-auto scroll-thin">
            ${NAV_ITEMS.map(
              (item) => `
              <button class="nav-btn text-[11px] sm:text-sm font-semibold px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg flex items-center gap-1 sm:gap-1.5 transition whitespace-nowrap flex-1 sm:flex-none justify-center ${
                item.id === 'search' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500'
              }" data-view="${item.id}">
                <i class="fas ${item.icon}"></i><span>${item.label}</span>
              </button>`
            ).join('')}
          </nav>
          <div class="hidden lg:flex items-center gap-2 text-xs text-slate-400">
            <i class="fas fa-info-circle"></i>
            <span>본 플랫폼은 교육 목적이며 법적 자문을 대체하지 않습니다</span>
          </div>
        </header>

        <main class="flex-1 p-2.5 sm:p-4 max-w-[1600px] w-full mx-auto">
          <div id="intro-banner"></div>
          <div id="view-search" class="flex flex-col lg:flex-row gap-3 sm:gap-4"></div>
          <div id="view-academy" class="hidden"></div>
          <div id="view-case-study" class="hidden"></div>
        </main>
      </div>
    `

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view))
    })

    renderIntroBanner()

    document.getElementById('view-search').innerHTML = `
      <section id="left-panel" class="w-full lg:flex-[3] space-y-3 sm:space-y-4 min-w-0"></section>
      <section id="right-panel" class="w-full lg:flex-[2] min-w-0"></section>
    `
    renderLeftPanel()
    renderChatPanel()
  }

  // ------------------------------------------------------------------
  // 인트로 배너 (첫 방문 환영 메시지, 닫으면 다시 안 보임)
  // ------------------------------------------------------------------
  const INTRO_DISMISSED_KEY = 'socra_intro_dismissed_v1'

  function renderIntroBanner() {
    const banner = document.getElementById('intro-banner')
    if (!banner) return
    if (localStorage.getItem(INTRO_DISMISSED_KEY) === '1') {
      banner.innerHTML = ''
      return
    }
    banner.innerHTML = `
      <div id="intro-card" class="relative bg-gradient-to-r from-indigo-600 to-indigo-500 text-white rounded-2xl p-5 sm:p-6 mb-4 overflow-hidden">
        <button id="intro-close-btn" class="absolute top-3 right-3 w-7 h-7 flex items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white text-sm" aria-label="닫기">
          <i class="fas fa-times"></i>
        </button>
        <div class="flex items-start gap-3 max-w-2xl">
          <div class="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center text-lg flex-shrink-0">
            <i class="fas fa-gavel"></i>
          </div>
          <div>
            <h2 class="font-bold text-base sm:text-lg mb-1">경매가 처음이어도 괜찮아요 👋</h2>
            <p class="text-xs sm:text-sm text-indigo-100 leading-relaxed">
              사건번호만 입력하면 권리분석·배당·위험도를 바로 확인할 수 있어요.
              막히는 부분은 <b>아카데미</b>에서 차근차근 배우고, <b>실전사례학습</b>에서 선배들의 경험을 참고해보세요.
            </p>
          </div>
        </div>
      </div>
    `
    document.getElementById('intro-close-btn').addEventListener('click', () => {
      localStorage.setItem(INTRO_DISMISSED_KEY, '1')
      const card = document.getElementById('intro-card')
      if (card) card.remove()
    })
  }

  function switchView(viewId) {
    state.currentView = viewId
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const active = btn.dataset.view === viewId
      btn.classList.toggle('bg-white', active)
      btn.classList.toggle('text-indigo-600', active)
      btn.classList.toggle('shadow-sm', active)
      btn.classList.toggle('text-slate-500', !active)
    })
    document.getElementById('view-search').classList.toggle('hidden', viewId !== 'search')
    document.getElementById('view-academy').classList.toggle('hidden', viewId !== 'academy')
    document.getElementById('view-case-study').classList.toggle('hidden', viewId !== 'case-study')

    if (viewId === 'academy' && !document.getElementById('academy-root')) {
      renderAcademyView()
    }
    if (viewId === 'case-study' && !document.getElementById('case-study-root')) {
      renderCaseStudyView()
    }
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
          <input id="search-input" type="text" placeholder="사건번호 또는 주소 입력 (예: 2024타경100001)"
            class="flex-1 border border-slate-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <button id="search-btn" class="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap">
            <i class="fas fa-search mr-1"></i> 검색
          </button>
        </div>
        <p class="text-[11px] text-slate-400 mt-1.5">
          <i class="fas fa-info-circle mr-1"></i>사건번호를 입력하면 등록된 물건은 바로 분석 결과가, 없는 물건은 등록 버튼이 나타나요.
        </p>
        <div id="property-list" class="mt-4 space-y-2 max-h-64 overflow-y-auto scroll-thin"></div>
      </div>

      <div id="analysis-container"></div>
      <div id="register-modal-root"></div>
    `

    document.getElementById('search-btn').addEventListener('click', doSearch)
    document.getElementById('search-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doSearch()
    })
    document.getElementById('open-register-btn').addEventListener('click', () => openRegisterModal())

    loadPropertyList('')
  }

  // ------------------------------------------------------------------
  // 새 물건 등록 모달
  // ------------------------------------------------------------------
  let rightRowCount = 0

  function rightRowTemplate(idx) {
    return `
      <div class="right-row grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-center pb-2 mb-1 border-b border-slate-100 sm:pb-0 sm:mb-0 sm:border-0" data-idx="${idx}">
        <select class="right-type col-span-2 sm:col-span-3 w-full border border-slate-300 rounded-lg px-2 py-2 text-xs">
          <option value="저당권">저당권</option>
          <option value="전세권">전세권</option>
          <option value="임차권">임차권</option>
          <option value="가압류">가압류</option>
          <option value="가처분">가처분</option>
          <option value="기타">기타</option>
        </select>
        <input type="number" class="right-priority col-span-1 sm:col-span-1 w-full border border-slate-300 rounded-lg px-1 py-2 text-xs text-center" placeholder="순위" value="${idx + 1}" min="1" />
        <input type="text" class="right-creditor col-span-1 sm:col-span-3 w-full border border-slate-300 rounded-lg px-2 py-2 text-xs" placeholder="채권자" />
        <input type="number" class="right-amount col-span-2 sm:col-span-3 w-full border border-slate-300 rounded-lg px-2 py-2 text-xs" placeholder="금액(원)" />
        <button type="button" class="remove-right-row col-span-2 sm:col-span-2 text-red-400 hover:text-red-600 text-xs py-1 sm:py-0">
          <i class="fas fa-trash"></i> 삭제
        </button>
      </div>
    `
  }

  function openRegisterModal(prefillPropertyId) {
    rightRowCount = 0
    const root = document.getElementById('register-modal-root')
    root.innerHTML = `
      <div id="register-modal-overlay" class="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-0 sm:p-4">
        <div class="bg-white rounded-none sm:rounded-2xl shadow-xl w-full max-w-2xl h-full sm:h-auto sm:max-h-[90vh] overflow-y-auto scroll-thin">
          <div class="px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white rounded-t-2xl">
            <h3 class="font-bold text-slate-800 text-sm sm:text-base"><i class="fas fa-plus-circle text-indigo-600 mr-1"></i> 새 물건 등록</h3>
            <button id="close-register-modal" class="text-slate-400 hover:text-slate-600 text-lg">&times;</button>
          </div>
          <div class="p-4 sm:p-6 space-y-4">
            <p class="text-xs text-slate-400 bg-slate-50 rounded-lg p-3">
              <i class="fas fa-info-circle mr-1"></i>
              경매마당, 대법원경매정보 등에서 확인한 물건 정보를 아래에 직접 입력해주세요. 입력한 값을 바탕으로 권리분석·배당·위험도가 자동 계산됩니다.
            </p>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="text-xs text-slate-500">사건번호(물건번호) *</label>
                <input id="reg-propertyId" type="text" placeholder="예: 2024타경200001" value="${
                  prefillPropertyId ? escapeHtml(prefillPropertyId) : ''
                }" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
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

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="text-xs text-slate-500">면적</label>
                <input id="reg-area" type="text" placeholder="예: 59.5㎡" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="text-xs text-slate-500">관할법원</label>
                <div class="flex gap-2 mt-1">
                  <input id="reg-court" type="text" placeholder="예: 서울중앙지방법원" class="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
                  <button type="button" id="court-auction-lookup-btn" title="대법원 경매정보에서 사건번호+관할법원으로 자동조회를 시도합니다. 실패 시 직접 입력하면 됩니다." class="shrink-0 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-600 whitespace-nowrap">
                    <i class="fas fa-search mr-1"></i>자동조회
                  </button>
                </div>
              </div>
            </div>

            <div id="court-auction-lookup-status" class="hidden text-xs rounded-lg p-3"></div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
              <div class="flex items-center justify-between mb-2 gap-2 flex-wrap">
                <label class="text-sm font-semibold text-slate-700">
                  <i class="fas fa-file-contract text-indigo-600 mr-1"></i>등기부등본 을구 권리 (선택 입력)
                </label>
                <div class="flex gap-2">
                  <input type="file" id="registry-pdf-input" accept="application/pdf" class="hidden" />
                  <button type="button" id="registry-pdf-upload-btn" title="등기사항전부증명서 PDF를 업로드하면 을구 권리 항목을 자동으로 인식해 채워줍니다. 인식에 실패해도 직접 입력하면 됩니다." class="text-xs font-semibold text-emerald-700 border border-emerald-200 hover:bg-emerald-50 px-2.5 py-1 rounded-lg whitespace-nowrap">
                    <i class="fas fa-file-pdf mr-1"></i>등기부등본 PDF 업로드
                  </button>
                  <button type="button" id="add-right-row" class="text-xs font-semibold text-indigo-600 border border-indigo-200 hover:bg-indigo-50 px-2.5 py-1 rounded-lg whitespace-nowrap">
                    <i class="fas fa-plus mr-1"></i>권리 추가
                  </button>
                </div>
              </div>
              <p class="text-[11px] text-slate-400 mb-2">우선순위(등기순서)가 빠를수록 작은 숫자를 입력하세요. 저당권/가압류/가처분 중 가장 빠른 것이 말소기준권리로 자동 판별됩니다. PDF 업로드로 자동 인식된 내용도 등록 전 반드시 원본과 대조해 확인해주세요.</p>
              <div id="registry-pdf-status" class="hidden text-xs rounded-lg p-3 mb-2"></div>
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
    document.getElementById('court-auction-lookup-btn').addEventListener('click', runCourtAuctionLookup)
    document.getElementById('registry-pdf-upload-btn').addEventListener('click', () => {
      document.getElementById('registry-pdf-input').click()
    })
    document.getElementById('registry-pdf-input').addEventListener('change', handleRegistryPdfUpload)

    // 기본으로 권리 1행 추가
    addRightRow()
  }

  // ------------------------------------------------------------------
  // 대법원 경매정보 "베스트 에포트" 자동조회
  // 사건번호 + 관할법원 입력 후 버튼 클릭 시 서버(/api/court-auction/lookup)를
  // 통해 대법원 내부 API를 조회한다. 대법원 사이트는 자동화에 민감해서
  // 항상 성공을 보장하지 못하므로(IP 차단 등), 실패해도 에러로 취급하지
  // 않고 기존 수동입력 필드를 그대로 사용할 수 있도록 안내만 한다.
  // ------------------------------------------------------------------
  async function runCourtAuctionLookup() {
    const statusEl = document.getElementById('court-auction-lookup-status')
    const btn = document.getElementById('court-auction-lookup-btn')
    const court = document.getElementById('reg-court').value.trim()
    const caseNumber = document.getElementById('reg-propertyId').value.trim()

    const showStatus = (variant, message) => {
      const styles = {
        loading: 'bg-slate-50 text-slate-500 border border-slate-200',
        success: 'bg-green-50 text-green-700 border border-green-200',
        warn: 'bg-amber-50 text-amber-700 border border-amber-200',
        error: 'bg-red-50 text-red-600 border border-red-100',
      }
      statusEl.className = `text-xs rounded-lg p-3 ${styles[variant] || styles.warn}`
      statusEl.innerHTML = message
      statusEl.classList.remove('hidden')
    }

    if (!court || !caseNumber) {
      showStatus('warn', '<i class="fas fa-exclamation-triangle mr-1"></i>사건번호와 관할법원을 먼저 입력해주세요.')
      return
    }

    btn.disabled = true
    const originalBtnHtml = btn.innerHTML
    btn.innerHTML = '<div class="spinner" style="width:12px;height:12px;border-width:2px;display:inline-block;"></div>'
    showStatus('loading', '<i class="fas fa-circle-notch fa-spin mr-1"></i>대법원 경매정보에서 조회 중입니다... (실패 시 직접 입력하시면 됩니다)')

    try {
      const res = await axios.post('/api/court-auction/lookup', { court, caseNumber })
      const result = res.data?.data

      if (result?.status === 'success' && result.data) {
        const d = result.data
        if (d.address) document.getElementById('reg-address').value = d.address
        if (d.courtName) document.getElementById('reg-court').value = d.courtName

        // 매각기일 이력 중 감정가가 있는 가장 최근 행을 사용
        const withAppraisal = (d.schedule || []).filter((s) => s.appraisalPrice)
        if (withAppraisal.length > 0) {
          const latest = withAppraisal[withAppraisal.length - 1]
          if (latest.appraisalPrice) {
            document.getElementById('reg-appraisalPrice').value = latest.appraisalPrice
          }
          if (latest.saleDate) {
            // datetime-local 입력 형식(YYYY-MM-DDTHH:mm)에 맞춰 날짜만 채움
            document.getElementById('reg-auctionDatetime').value = `${latest.saleDate}T10:00`
          }
        }

        showStatus(
          'success',
          `<i class="fas fa-check-circle mr-1"></i>${escapeHtml(result.message)} ${
            d.caseName ? `(${escapeHtml(d.caseName)})` : ''
          }`
        )
      } else if (result?.status === 'blocked') {
        showStatus('warn', `<i class="fas fa-ban mr-1"></i>${escapeHtml(result.message)}`)
      } else if (result?.status === 'not_found') {
        showStatus('warn', `<i class="fas fa-question-circle mr-1"></i>${escapeHtml(result.message)}`)
      } else {
        showStatus('warn', `<i class="fas fa-exclamation-triangle mr-1"></i>${escapeHtml(result?.message || '자동조회에 실패했습니다. 직접 입력해주세요.')}`)
      }
    } catch (e) {
      showStatus('error', '<i class="fas fa-times-circle mr-1"></i>자동조회 요청 중 오류가 발생했습니다. 직접 입력해주세요.')
    } finally {
      btn.disabled = false
      btn.innerHTML = originalBtnHtml
    }
  }

  function addRightRow(prefill) {
    const container = document.getElementById('right-rows')
    const idx = rightRowCount++
    const wrap = document.createElement('div')
    wrap.innerHTML = rightRowTemplate(idx)
    const rowEl = wrap.firstElementChild
    container.appendChild(rowEl)
    rowEl.querySelector('.remove-right-row').addEventListener('click', () => rowEl.remove())

    if (prefill) {
      const typeSel = rowEl.querySelector('.right-type')
      if (prefill.rightType && Array.from(typeSel.options).some((o) => o.value === prefill.rightType)) {
        typeSel.value = prefill.rightType
      }
      if (prefill.priority) rowEl.querySelector('.right-priority').value = prefill.priority
      if (prefill.creditor) rowEl.querySelector('.right-creditor').value = prefill.creditor
      if (prefill.amount) rowEl.querySelector('.right-amount').value = prefill.amount
    }
    return rowEl
  }

  // ------------------------------------------------------------------
  // 등기부등본(등기사항전부증명서) PDF "베스트 에포트" 자동 파싱
  // PDF를 업로드하면 서버(/api/registry/parse-pdf)가 을구 권리 항목을
  // 최대한 인식해서 돌려준다. 등기소/열람 방식마다 레이아웃이 달라
  // 100% 인식을 보장하지 않으므로, 결과는 항상 "미리보기 + 확인 후 적용"
  // 형태로 보여주고, 실패/부분인식/미발견이어도 기존 수동입력(권리 추가
  // 버튼으로 직접 행 추가)을 그대로 사용할 수 있다.
  // ------------------------------------------------------------------
  async function handleRegistryPdfUpload(e) {
    const input = e.target
    const file = input.files && input.files[0]
    if (!file) return

    const statusEl = document.getElementById('registry-pdf-status')
    const btn = document.getElementById('registry-pdf-upload-btn')

    const showStatus = (variant, html) => {
      const styles = {
        loading: 'bg-slate-50 text-slate-500 border border-slate-200',
        success: 'bg-green-50 text-green-700 border border-green-200',
        warn: 'bg-amber-50 text-amber-700 border border-amber-200',
        error: 'bg-red-50 text-red-600 border border-red-100',
      }
      statusEl.className = `text-xs rounded-lg p-3 mb-2 ${styles[variant] || styles.warn}`
      statusEl.innerHTML = html
      statusEl.classList.remove('hidden')
    }

    if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      showStatus('error', '<i class="fas fa-times-circle mr-1"></i>PDF 파일만 업로드할 수 있습니다.')
      input.value = ''
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      showStatus('error', '<i class="fas fa-times-circle mr-1"></i>파일이 너무 큽니다 (최대 10MB).')
      input.value = ''
      return
    }

    const originalBtnHtml = btn.innerHTML
    btn.disabled = true
    btn.innerHTML = '<div class="spinner" style="width:12px;height:12px;border-width:2px;display:inline-block;"></div>'
    showStatus('loading', '<i class="fas fa-circle-notch fa-spin mr-1"></i>PDF에서 을구 권리 정보를 분석하고 있습니다...')

    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await axios.post('/api/registry/parse-pdf', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      const result = res.data?.data

      if (!result) {
        showStatus('warn', '<i class="fas fa-exclamation-triangle mr-1"></i>자동 인식에 실패했습니다. 아래 "권리 추가" 버튼으로 직접 입력해주세요.')
        return
      }

      // 주소는 status와 무관하게 인식되었으면 채워준다 (사용자가 비워둔 경우만)
      if (result.address) {
        const addressInput = document.getElementById('reg-address')
        if (!addressInput.value.trim()) addressInput.value = result.address
      }

      if ((result.status === 'success' || result.status === 'partial') && result.rights && result.rights.length > 0) {
        // 기존 빈 권리 행(사용자가 아직 입력하지 않은 기본 1행)은 정리하고 인식 결과로 대체
        const container = document.getElementById('right-rows')
        const existingRows = Array.from(container.querySelectorAll('.right-row'))
        const allEmpty = existingRows.every((row) => {
          return !row.querySelector('.right-creditor').value.trim() && !row.querySelector('.right-amount').value
        })
        if (allEmpty) {
          existingRows.forEach((row) => row.remove())
        }

        result.rights.forEach((r) => {
          addRightRow({
            rightType: r.rightType,
            priority: r.priority,
            creditor: r.creditor,
            amount: r.amount,
          })
        })

        const warnHtml =
          result.warnings && result.warnings.length > 0
            ? `<ul class="list-disc list-inside mt-1">${result.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`
            : ''
        showStatus(
          result.status === 'success' ? 'success' : 'warn',
          `<i class="fas fa-${result.status === 'success' ? 'check-circle' : 'exclamation-triangle'} mr-1"></i>${escapeHtml(result.message)}${warnHtml}`
        )
      } else {
        // not_found / error 인 경우: 예외로 취급하지 않고 상태 메시지만 안내, 기존 수동입력 유지
        showStatus('warn', `<i class="fas fa-info-circle mr-1"></i>${escapeHtml(result.message || 'PDF에서 권리 정보를 인식하지 못했습니다. 직접 입력해주세요.')}`)
      }
    } catch (err) {
      const msg = err.response?.data?.message
      showStatus('error', `<i class="fas fa-times-circle mr-1"></i>${escapeHtml(msg || 'PDF 업로드 중 오류가 발생했습니다. 직접 입력해주세요.')}`)
    } finally {
      btn.disabled = false
      btn.innerHTML = originalBtnHtml
      input.value = '' // 같은 파일 재업로드 가능하도록 초기화
    }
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

  // 사건번호 형식 감지 (예: 2024타경100001, 2023타경12345 등)
  const CASE_NUMBER_PATTERN = /^\d{4}타(경|기|정|공)\d+$/

  async function loadPropertyList(query) {
    const listEl = document.getElementById('property-list')
    listEl.innerHTML = `<div class="flex justify-center py-4"><div class="spinner"></div></div>`
    try {
      const res = await axios.get('/api/properties/search', { params: { query } })
      const properties = res.data.data || []
      if (properties.length === 0) {
        const trimmedQuery = (query || '').trim()
        if (CASE_NUMBER_PATTERN.test(trimmedQuery)) {
          // 사건번호 형식인데 우리 DB에 없는 경우 → 바로 등록 CTA 제공
          listEl.innerHTML = `
            <div class="text-center py-4 space-y-2">
              <p class="text-sm text-slate-500">
                <i class="fas fa-search text-slate-300 mr-1"></i>
                "${escapeHtml(trimmedQuery)}" 사건번호는 아직 등록된 물건이 없어요.
              </p>
              <p class="text-xs text-slate-400">대법원경매/경매마당 등에서 확인한 정보를 직접 입력하면 바로 권리분석·배당·위험도를 확인할 수 있어요.</p>
              <button id="cta-register-case" class="text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 px-4 py-2 rounded-lg">
                <i class="fas fa-plus mr-1"></i>"${escapeHtml(trimmedQuery)}" 지금 등록하고 분석하기
              </button>
            </div>
          `
          document.getElementById('cta-register-case').addEventListener('click', () => openRegisterModal(trimmedQuery))
          return
        }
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
    // 사건번호를 정확히 입력한 경우: 목록에서 또 클릭할 필요 없이 바로 상세 분석으로 진입 시도
    if (CASE_NUMBER_PATTERN.test(query)) {
      selectProperty(query, { fallbackToList: true })
      return
    }
    loadPropertyList(query)
  }

  async function selectProperty(propertyId, options) {
    const opts = options || {}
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
      const notFound = e.response && e.response.status === 404
      if (notFound && opts.fallbackToList) {
        // 사건번호 검색인데 DB에 없는 경우 → 목록 영역에 등록 CTA를 보여줌
        container.innerHTML = ''
        loadPropertyList(propertyId)
        return
      }
      container.innerHTML = `<div class="bg-white rounded-2xl shadow-sm border border-red-200 p-6 text-red-500 text-sm">물건 정보를 불러오는 중 오류가 발생했습니다.</div>`
    }
  }

  const RISK_LEVEL_CLASS = { safe: 'safe', caution: 'caution', danger: 'danger' }

  // 위험도/인수권리/배당부족을 종합해 "낙찰까지 진행 가능한지" 최종 결론을 만든다
  function buildConclusion(analysis) {
    const { rights, dividend, risk, investment } = analysis
    const assumedRights = rights.filter((r) => r.is_assumed)
    const underDividend = dividend.dividends.filter(
      (d) => (d.right_type === '전세권' || d.right_type === '임차권') && d.dividend_amount === 0
    )

    const hasSeizure = rights.some((r) => r.right_type === '가압류' || r.right_type === '가처분')

    const checklist = [
      { label: '인수해야 하는 선순위 권리 없음', pass: assumedRights.length === 0 },
      { label: '가압류·가처분 등 법적 분쟁 요소 없음', pass: !hasSeizure },
      { label: '배당을 못 받는 임차인(명도 저항 가능성) 없음', pass: underDividend.length === 0 },
      { label: '예상 총 소요자금이 감정가 이내', pass: investment.total_investment <= analysis.property.appraisal_price },
    ]

    let verdict, verdictClass, verdictIcon
    if (risk.risk_level === 'safe') {
      verdict = '지금 조건이라면 낙찰까지 진행을 고려해볼 수 있는 물건입니다.'
      verdictClass = 'safe'
      verdictIcon = 'fa-circle-check'
    } else if (risk.risk_level === 'caution') {
      verdict = '진행은 가능하지만 명도 협의 등 넘어야 할 변수가 있습니다. 신중히 검토 후 결정하세요.'
      verdictClass = 'caution'
      verdictIcon = 'fa-triangle-exclamation'
    } else {
      verdict = risk.override_reason
        ? `${risk.override_reason} 이 상태로는 낙찰까지 진행하지 않는 것을 권장합니다.`
        : '위험 요소가 커서 초보자는 낙찰까지 진행하지 않는 것을 권장합니다.'
      verdictClass = 'danger'
      verdictIcon = 'fa-circle-xmark'
    }

    return { checklist, verdict, verdictClass, verdictIcon }
  }

  const VERDICT_STYLE = {
    safe: { bg: 'bg-green-50', border: 'border-green-200', text: 'text-green-700', icon: 'text-green-600' },
    caution: { bg: 'bg-amber-50', border: 'border-amber-200', text: 'text-amber-700', icon: 'text-amber-600' },
    danger: { bg: 'bg-red-50', border: 'border-red-200', text: 'text-red-700', icon: 'text-red-600' },
  }

  function renderConclusionCard(analysis) {
    const { checklist, verdict, verdictClass, verdictIcon } = buildConclusion(analysis)
    const style = VERDICT_STYLE[verdictClass]
    const checklistHtml = checklist
      .map(
        (c) => `
      <li class="flex items-center gap-2">
        <i class="fas ${c.pass ? 'fa-check-circle text-green-500' : 'fa-times-circle text-red-500'}"></i>
        <span class="${c.pass ? 'text-slate-600' : 'text-slate-700 font-medium'}">${escapeHtml(c.label)}</span>
      </li>`
      )
      .join('')

    return `
      <div class="rounded-xl border ${style.border} ${style.bg} p-4">
        <p class="text-[11px] font-semibold text-slate-400 mb-2 tracking-wide">
          <i class="fas fa-flag-checkered mr-1"></i>결론 · 낙찰까지 진행 가능 여부
        </p>
        <ul class="space-y-1.5 text-sm mb-3">${checklistHtml}</ul>
        <div class="flex items-start gap-2 pt-3 border-t ${style.border}">
          <i class="fas ${verdictIcon} ${style.icon} mt-0.5"></i>
          <p class="text-sm font-semibold ${style.text} leading-relaxed">${escapeHtml(verdict)}</p>
        </div>
        <p class="text-[11px] text-slate-400 mt-2">
          <i class="fas fa-info-circle mr-1"></i>본 결론은 입력된 데이터 기반 참고용 판단이며, 실제 입찰 전 등기부등본 원본 확인과 임장(현장 방문)이 반드시 필요합니다.
        </p>
      </div>
    `
  }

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

        <!-- 종합 결론 -->
        ${renderConclusionCard(analysis)}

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
      <div class="bg-white rounded-2xl shadow-sm border border-slate-200 flex flex-col h-[70vh] lg:h-[calc(100vh-7rem)] lg:sticky lg:top-20">
        <div class="px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-200 flex items-center gap-2 flex-shrink-0">
          <div class="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 flex-shrink-0">
            <i class="fas fa-robot"></i>
          </div>
          <div class="min-w-0">
            <p class="font-bold text-sm text-slate-800">소크라 <span class="font-normal text-slate-400">· 경매 튜터봇</span></p>
            <p class="text-[11px] text-slate-400">스스로 깨닫는 권리분석 학습</p>
          </div>
        </div>

        <div id="chat-messages" class="flex-1 overflow-y-auto scroll-thin p-3 sm:p-4 space-y-3"></div>

        <div id="followup-container" class="px-3 sm:px-4 pb-2 flex flex-wrap gap-1.5 flex-shrink-0"></div>

        <div class="p-2.5 sm:p-3 border-t border-slate-200 flex-shrink-0">
          <div class="flex gap-2">
            <input id="chat-input" type="text" placeholder="궁금한 점을 물어보세요..."
              class="flex-1 min-w-0 border border-slate-300 rounded-full px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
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
        history: state.chatHistory.slice(0, -1).slice(-12),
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
  // 아카데미 뷰
  // ------------------------------------------------------------------
  function renderAcademyView() {
    const root = document.getElementById('view-academy')
    const curriculum = (window.ACADEMY_CURRICULUM || []).slice().sort((a, b) => a.order - b.order)
    const progress = getAcademyProgress()
    const doneCount = curriculum.filter((m) => progress[m.id]).length

    root.innerHTML = `
      <div id="academy-root" class="flex flex-col lg:flex-row gap-3 sm:gap-4">
        <section class="w-full lg:flex-[2] space-y-3 min-w-0">
          <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-5">
            <h2 class="font-bold text-slate-800 flex items-center gap-2 mb-1">
              <i class="fas fa-graduation-cap text-indigo-600"></i> 아카데미 커리큘럼
            </h2>
            <p class="text-xs text-slate-500 mb-3">비로그인으로도 학습 진도가 이 브라우저에 저장됩니다.</p>
            <div class="bg-slate-100 rounded-full h-2 overflow-hidden">
              <div class="bg-indigo-600 h-full transition-all" style="width:${
                curriculum.length ? (doneCount / curriculum.length) * 100 : 0
              }%"></div>
            </div>
            <p class="text-[11px] text-slate-400 mt-1.5">${doneCount} / ${curriculum.length} 완료</p>
          </div>
          <div id="academy-module-list" class="space-y-2 lg:max-h-[60vh] lg:overflow-y-auto scroll-thin"></div>
        </section>
        <section class="w-full lg:flex-[3] min-w-0">
          <div id="academy-content" class="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-6"></div>
        </section>
      </div>
    `

    renderAcademyModuleList(curriculum)

    const firstId = state.currentAcademyModuleId || (curriculum[0] && curriculum[0].id)
    if (firstId) renderAcademyContent(firstId)
  }

  function renderAcademyModuleList(curriculum) {
    const listEl = document.getElementById('academy-module-list')
    const progress = getAcademyProgress()
    listEl.innerHTML = curriculum
      .map((m) => {
        const active = m.id === state.currentAcademyModuleId
        const done = !!progress[m.id]
        return `
        <button class="academy-module-btn w-full text-left rounded-xl p-3.5 border transition ${
          active ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-50'
        }" data-id="${m.id}">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <div class="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                done ? 'bg-green-100 text-green-600' : 'bg-indigo-100 text-indigo-600'
              }">
                <i class="fas ${done ? 'fa-check' : m.icon}"></i>
              </div>
              <div class="min-w-0">
                <p class="text-[10px] font-semibold text-indigo-500">${escapeHtml(m.badge)}</p>
                <p class="text-sm font-semibold text-slate-800 truncate">${escapeHtml(m.title)}</p>
              </div>
            </div>
            <span class="text-[10px] text-slate-400 flex-shrink-0"><i class="far fa-clock mr-0.5"></i>${m.estimatedMinutes}분</span>
          </div>
        </button>
      `
      })
      .join('')

    listEl.querySelectorAll('.academy-module-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.currentAcademyModuleId = btn.dataset.id
        renderAcademyModuleList(window.ACADEMY_CURRICULUM)
        renderAcademyContent(btn.dataset.id)
      })
    })
  }

  function renderAcademyContent(moduleId) {
    state.currentAcademyModuleId = moduleId
    const m = (window.ACADEMY_CURRICULUM || []).find((x) => x.id === moduleId)
    const contentEl = document.getElementById('academy-content')
    if (!m) {
      contentEl.innerHTML = `<p class="text-sm text-slate-400">모듈을 찾을 수 없습니다.</p>`
      return
    }
    const progress = getAcademyProgress()
    const done = !!progress[m.id]

    const sectionsHtml = m.sections
      .map(
        (s) => `
      <div class="border-b border-slate-100 pb-4 mb-4 last:border-0 last:mb-0 last:pb-0">
        <h4 class="font-bold text-slate-800 mb-2">${escapeHtml(s.heading)}</h4>
        <div class="space-y-1.5">
          ${s.body.map((p) => `<p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(p)}</p>`).join('')}
        </div>
        ${
          s.tip
            ? `<div class="mt-2.5 bg-indigo-50 border border-indigo-100 rounded-lg p-2.5 text-xs text-indigo-700">
                <i class="fas fa-lightbulb mr-1"></i>${escapeHtml(s.tip)}
              </div>`
            : ''
        }
      </div>
    `
      )
      .join('')

    contentEl.innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-2 mb-1">
        <span class="text-[11px] font-semibold text-indigo-500">${escapeHtml(m.badge)}</span>
        <button id="toggle-done-btn" class="text-xs font-semibold px-3 py-1.5 rounded-lg border ${
          done ? 'border-green-300 text-green-600 bg-green-50' : 'border-slate-200 text-slate-400'
        }">
          <i class="fas fa-check-circle mr-1"></i>${done ? '학습 완료' : '완료로 표시'}
        </button>
      </div>
      <h3 class="font-bold text-xl text-slate-800 mb-1">${escapeHtml(m.title)}</h3>
      <p class="text-sm text-slate-500 mb-5">${escapeHtml(m.summary)}</p>
      <div>${sectionsHtml}</div>
    `

    document.getElementById('toggle-done-btn').addEventListener('click', () => {
      const cur = getAcademyProgress()
      setAcademyModuleDone(m.id, !cur[m.id])
      state.currentAcademyModuleId = m.id
      // 진도 바(상단 헤더) + 모듈 목록 + 본문을 한 번에 다시 그림
      renderAcademyView()
    })
  }

  // ------------------------------------------------------------------
  // 실전 사례학습 뷰
  // ------------------------------------------------------------------
  const CASE_RISK_LABEL = { safe: '🟢 안전', caution: '🟡 주의', danger: '🔴 위험' }

  function renderCaseStudyView() {
    const root = document.getElementById('view-case-study')
    root.innerHTML = `
      <div id="case-study-root" class="space-y-4">
        <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-5">
          <div class="flex items-center justify-between flex-wrap gap-2 mb-3">
            <h2 class="font-bold text-slate-800 flex items-center gap-2">
              <i class="fas fa-folder-open text-indigo-600"></i> 실전 사례학습
            </h2>
            <button id="open-case-register-btn" class="text-xs font-semibold text-indigo-600 border border-indigo-200 hover:bg-indigo-50 px-3 py-1.5 rounded-lg whitespace-nowrap">
              <i class="fas fa-plus mr-1"></i>내 사례 등록하기
            </button>
          </div>
          <p class="text-xs text-slate-400 bg-slate-50 rounded-lg p-3 mb-3">
            <i class="fas fa-info-circle mr-1"></i>
            📚 <b>학습용 예시 사례</b>는 운영진이 교육 목적으로 구성한 가상의 사례이며, 실제 대법원 경매 낙찰 기록이 아닙니다.
            🙋 <b>사용자 등록 사례</b>는 다른 이용자가 직접 입력한 경험담으로, 사실 여부가 검증되지 않았으니 참고용으로만 활용하세요.
          </p>
          <div class="flex flex-wrap gap-2 text-xs">
            <select id="filter-risk" class="border border-slate-300 rounded-lg px-3 py-1.5">
              <option value="">신호등 전체</option>
              <option value="safe">🟢 안전</option>
              <option value="caution">🟡 주의</option>
              <option value="danger">🔴 위험</option>
            </select>
            <select id="filter-source" class="border border-slate-300 rounded-lg px-3 py-1.5">
              <option value="">출처 전체</option>
              <option value="example">📚 학습용 예시</option>
              <option value="user">🙋 사용자 등록</option>
            </select>
          </div>
        </div>

        <div id="case-study-list" class="grid md:grid-cols-2 gap-3"></div>
        <div id="case-study-detail-root"></div>
        <div id="case-study-register-root"></div>
      </div>
    `

    document.getElementById('filter-risk').addEventListener('change', (e) => {
      state.caseStudyFilters.risk = e.target.value
      loadCaseStudyList()
    })
    document.getElementById('filter-source').addEventListener('change', (e) => {
      state.caseStudyFilters.source = e.target.value
      loadCaseStudyList()
    })
    document.getElementById('open-case-register-btn').addEventListener('click', openCaseRegisterModal)

    loadCaseStudyList()
  }

  async function loadCaseStudyList() {
    const listEl = document.getElementById('case-study-list')
    listEl.innerHTML = `<div class="col-span-2 flex justify-center py-8"><div class="spinner"></div></div>`
    try {
      const params = {}
      if (state.caseStudyFilters.risk) params.risk = state.caseStudyFilters.risk
      if (state.caseStudyFilters.source) params.source = state.caseStudyFilters.source
      const res = await axios.get('/api/case-studies', { params })
      const cases = res.data.data || []
      if (cases.length === 0) {
        listEl.innerHTML = `<p class="col-span-2 text-sm text-slate-400 text-center py-8">해당 조건의 사례가 없습니다.</p>`
        return
      }
      listEl.innerHTML = cases
        .map(
          (cs) => `
        <div class="case-study-card bg-white rounded-2xl shadow-sm border border-slate-200 p-4 cursor-pointer hover:border-indigo-300 transition" data-id="${cs.case_id}">
          <div class="flex items-start justify-between gap-2">
            <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${
              cs.is_example ? 'bg-slate-100 text-slate-500' : 'bg-amber-100 text-amber-700'
            }">${cs.is_example ? '📚 학습용 예시' : '🙋 사용자 등록'}</span>
            <span class="risk-badge ${cs.risk_level}">${CASE_RISK_LABEL[cs.risk_level] || cs.risk_level}</span>
          </div>
          <h3 class="font-bold text-sm text-slate-800 mt-2 leading-snug">${escapeHtml(cs.title)}</h3>
          <p class="text-xs text-slate-500 mt-1">${escapeHtml(cs.region)} · ${escapeHtml(cs.building_type)} · 난이도 ${escapeHtml(cs.difficulty)}</p>
          <div class="flex justify-between items-center mt-3 text-xs">
            <span class="text-slate-400">감정가 ${formatWon(cs.appraisal_price)}</span>
            <span class="font-semibold text-indigo-600">낙찰가 ${formatWon(cs.winning_bid_price)} (${cs.bid_ratio ? Math.round(cs.bid_ratio * 100) : '-'}%)</span>
          </div>
        </div>
      `
        )
        .join('')

      listEl.querySelectorAll('.case-study-card').forEach((card) => {
        card.addEventListener('click', () => openCaseStudyDetail(card.dataset.id))
      })
    } catch (e) {
      listEl.innerHTML = `<p class="col-span-2 text-sm text-red-500 text-center py-8">목록을 불러오는 중 오류가 발생했습니다.</p>`
    }
  }

  async function openCaseStudyDetail(caseId) {
    const root = document.getElementById('case-study-detail-root')
    root.innerHTML = `
      <div class="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-4" id="case-detail-overlay">
        <div class="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto scroll-thin p-6">
          <div class="flex justify-center py-10"><div class="spinner"></div></div>
        </div>
      </div>
    `
    document.getElementById('case-detail-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'case-detail-overlay') root.innerHTML = ''
    })

    try {
      const res = await axios.get('/api/case-studies/' + encodeURIComponent(caseId))
      const cs = res.data.data
      const box = root.querySelector('.bg-white')
      box.innerHTML = `
        <div class="flex items-start justify-between gap-2 mb-1">
          <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${
            cs.is_example ? 'bg-slate-100 text-slate-500' : 'bg-amber-100 text-amber-700'
          }">${cs.is_example ? '📚 학습용 예시 사례 (실제 낙찰 기록 아님)' : '🙋 사용자 등록 사례 (검증되지 않음)'}</span>
          <button id="close-case-detail" class="text-slate-400 hover:text-slate-600 text-lg leading-none">&times;</button>
        </div>
        <div class="flex items-center justify-between flex-wrap gap-2 mb-3">
          <h3 class="font-bold text-lg text-slate-800">${escapeHtml(cs.title)}</h3>
          <span class="risk-badge ${cs.risk_level}">${CASE_RISK_LABEL[cs.risk_level] || cs.risk_level}</span>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4 text-xs">
          <div class="bg-slate-50 rounded-lg p-2.5"><p class="text-slate-400">지역</p><p class="font-semibold text-slate-700">${escapeHtml(cs.region)}</p></div>
          <div class="bg-slate-50 rounded-lg p-2.5"><p class="text-slate-400">유형</p><p class="font-semibold text-slate-700">${escapeHtml(cs.building_type)}</p></div>
          <div class="bg-slate-50 rounded-lg p-2.5"><p class="text-slate-400">감정가</p><p class="font-semibold text-slate-700">${formatWon(cs.appraisal_price)}</p></div>
          <div class="bg-slate-50 rounded-lg p-2.5"><p class="text-slate-400">낙찰가</p><p class="font-semibold text-slate-700">${formatWon(cs.winning_bid_price)}</p></div>
        </div>

        <div class="space-y-3">
          <div>
            <h4 class="text-sm font-bold text-slate-700 mb-1"><i class="fas fa-file-contract text-indigo-500 mr-1"></i>권리관계 요약</h4>
            <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(cs.rights_summary)}</p>
          </div>
          ${
            cs.dividend_summary
              ? `<div>
              <h4 class="text-sm font-bold text-slate-700 mb-1"><i class="fas fa-coins text-indigo-500 mr-1"></i>배당 결과</h4>
              <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(cs.dividend_summary)}</p>
            </div>`
              : ''
          }
          <div class="bg-indigo-50 border border-indigo-100 rounded-lg p-3">
            <h4 class="text-sm font-bold text-indigo-700 mb-1"><i class="fas fa-lightbulb mr-1"></i>이 사례에서 배울 점</h4>
            <p class="text-sm text-indigo-700 leading-relaxed">${escapeHtml(cs.lessons_learned)}</p>
          </div>
          ${
            cs.eviction_story
              ? `<div>
              <h4 class="text-sm font-bold text-slate-700 mb-1"><i class="fas fa-key text-indigo-500 mr-1"></i>명도 과정</h4>
              <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(cs.eviction_story)}</p>
            </div>`
              : ''
          }
          ${
            cs.pitfalls
              ? `<div class="bg-amber-50 border border-amber-100 rounded-lg p-3">
              <h4 class="text-sm font-bold text-amber-700 mb-1"><i class="fas fa-exclamation-triangle mr-1"></i>함정/주의사항</h4>
              <p class="text-sm text-amber-700 leading-relaxed">${escapeHtml(cs.pitfalls)}</p>
            </div>`
              : ''
          }
        </div>
        ${
          !cs.is_example
            ? `<p class="text-[11px] text-slate-400 mt-4">등록자: ${escapeHtml(cs.submitted_by || '익명')}</p>`
            : ''
        }
      `
      document.getElementById('close-case-detail').addEventListener('click', () => (root.innerHTML = ''))
    } catch (e) {
      root.querySelector('.bg-white').innerHTML = `<p class="text-sm text-red-500 text-center py-8">사례를 불러오는 중 오류가 발생했습니다.</p>`
    }
  }

  function openCaseRegisterModal() {
    const root = document.getElementById('case-study-register-root')
    root.innerHTML = `
      <div id="case-register-overlay" class="fixed inset-0 bg-black/40 z-40 flex items-center justify-center p-0 sm:p-4">
        <div class="bg-white rounded-none sm:rounded-2xl shadow-xl w-full max-w-xl h-full sm:h-auto sm:max-h-[90vh] overflow-y-auto scroll-thin">
          <div class="px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white rounded-t-2xl">
            <h3 class="font-bold text-slate-800 text-sm sm:text-base"><i class="fas fa-plus-circle text-indigo-600 mr-1"></i> 내 실전 사례 등록하기</h3>
            <button id="close-case-register" class="text-slate-400 hover:text-slate-600 text-lg">&times;</button>
          </div>
          <div class="p-4 sm:p-6 space-y-3">
            <p class="text-xs text-slate-400 bg-slate-50 rounded-lg p-3">
              <i class="fas fa-info-circle mr-1"></i>
              본인이 직접 검증한 실제 사례만 등록해주세요. 등록된 내용은 "🙋 사용자 등록 사례(검증되지 않음)"로 표시되며, 개인정보(정확한 동호수 등)는 가급적 제외해주세요.
            </p>
            <div>
              <label class="text-xs text-slate-500">제목 *</label>
              <input id="cs-title" type="text" placeholder="예: 선순위 전세권 함정을 피한 사례" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="text-xs text-slate-500">지역 *</label>
                <input id="cs-region" type="text" placeholder="예: 서울시 강남구" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="text-xs text-slate-500">건물종류 *</label>
                <select id="cs-buildingType" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm">
                  <option value="아파트">아파트</option>
                  <option value="빌라">빌라</option>
                  <option value="오피스텔">오피스텔</option>
                  <option value="상가">상가</option>
                  <option value="토지">토지</option>
                  <option value="기타">기타</option>
                </select>
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="text-xs text-slate-500">감정가(원) *</label>
                <input id="cs-appraisalPrice" type="number" placeholder="500000000" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="text-xs text-slate-500">낙찰가(원) *</label>
                <input id="cs-winningBidPrice" type="number" placeholder="350000000" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="text-xs text-slate-500">신호등 판단 *</label>
                <select id="cs-riskLevel" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm">
                  <option value="safe">🟢 안전</option>
                  <option value="caution">🟡 주의</option>
                  <option value="danger">🔴 위험</option>
                </select>
              </div>
              <div>
                <label class="text-xs text-slate-500">난이도</label>
                <select id="cs-difficulty" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm">
                  <option value="초급">초급</option>
                  <option value="중급">중급</option>
                  <option value="고급">고급</option>
                </select>
              </div>
            </div>
            <div>
              <label class="text-xs text-slate-500">권리관계 요약 *</label>
              <textarea id="cs-rightsSummary" rows="2" placeholder="말소기준권리, 인수/소멸 여부 등을 설명해주세요." class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"></textarea>
            </div>
            <div>
              <label class="text-xs text-slate-500">이 사례에서 배운 점 *</label>
              <textarea id="cs-lessonsLearned" rows="2" placeholder="다른 학습자에게 전하고 싶은 핵심 교훈" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"></textarea>
            </div>
            <div>
              <label class="text-xs text-slate-500">명도 과정 (선택)</label>
              <textarea id="cs-evictionStory" rows="2" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"></textarea>
            </div>
            <div>
              <label class="text-xs text-slate-500">닉네임 (선택)</label>
              <input id="cs-submittedBy" type="text" placeholder="익명" class="w-full mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm" />
            </div>

            <div id="case-register-error" class="hidden text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg p-3"></div>

            <div class="flex justify-end gap-2 pt-2">
              <button id="cancel-case-register" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-500 hover:bg-slate-100">취소</button>
              <button id="submit-case-register" class="px-5 py-2 rounded-lg text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white">
                <i class="fas fa-check mr-1"></i>등록하기
              </button>
            </div>
          </div>
        </div>
      </div>
    `

    document.getElementById('close-case-register').addEventListener('click', closeCaseRegisterModal)
    document.getElementById('cancel-case-register').addEventListener('click', closeCaseRegisterModal)
    document.getElementById('case-register-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'case-register-overlay') closeCaseRegisterModal()
    })
    document.getElementById('submit-case-register').addEventListener('click', submitCaseRegister)
  }

  function closeCaseRegisterModal() {
    document.getElementById('case-study-register-root').innerHTML = ''
  }

  async function submitCaseRegister() {
    const errorEl = document.getElementById('case-register-error')
    errorEl.classList.add('hidden')

    const title = document.getElementById('cs-title').value.trim()
    const region = document.getElementById('cs-region').value.trim()
    const buildingType = document.getElementById('cs-buildingType').value
    const appraisalPrice = parseInt(document.getElementById('cs-appraisalPrice').value, 10)
    const winningBidPrice = parseInt(document.getElementById('cs-winningBidPrice').value, 10)
    const riskLevel = document.getElementById('cs-riskLevel').value
    const difficulty = document.getElementById('cs-difficulty').value
    const rightsSummary = document.getElementById('cs-rightsSummary').value.trim()
    const lessonsLearned = document.getElementById('cs-lessonsLearned').value.trim()
    const evictionStory = document.getElementById('cs-evictionStory').value.trim()
    const submittedBy = document.getElementById('cs-submittedBy').value.trim()

    if (!title || !region || !appraisalPrice || !winningBidPrice || !rightsSummary || !lessonsLearned) {
      errorEl.textContent = '제목, 지역, 감정가, 낙찰가, 권리관계 요약, 배운 점은 필수 입력 항목입니다.'
      errorEl.classList.remove('hidden')
      return
    }

    const payload = {
      title,
      region,
      buildingType,
      appraisalPrice,
      winningBidPrice,
      riskLevel,
      difficulty,
      rightsSummary,
      lessonsLearned,
      evictionStory: evictionStory || undefined,
      submittedBy: submittedBy || undefined,
    }

    const submitBtn = document.getElementById('submit-case-register')
    submitBtn.disabled = true
    submitBtn.innerHTML = '<div class="spinner" style="width:16px;height:16px;border-width:2px;display:inline-block;"></div>'

    try {
      await axios.post('/api/case-studies', payload)
      closeCaseRegisterModal()
      document.getElementById('filter-source').value = ''
      state.caseStudyFilters.source = ''
      await loadCaseStudyList()
    } catch (e) {
      const msg = e.response?.data?.message || '등록 중 오류가 발생했습니다.'
      errorEl.textContent = msg
      errorEl.classList.remove('hidden')
      submitBtn.disabled = false
      submitBtn.innerHTML = '<i class="fas fa-check mr-1"></i>등록하기'
    }
  }

  // ------------------------------------------------------------------
  // 초기화
  // ------------------------------------------------------------------
  document.addEventListener('DOMContentLoaded', renderLayout)
})()
