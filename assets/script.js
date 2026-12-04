const todoTitle = document.getElementById('Ytitle');
const todoDetail = document.getElementById('Ydeploy');
const todoDate = document.getElementById('Ydate');
const todoUrl = document.getElementById('Yurl');
const todoCommit = document.getElementById('Ycommit');
const todoMonth = document.getElementById('Ymonth');
const addButton = document.getElementById('Ysubmit');
const todoList = document.getElementById('todo-list');
const loadButton = document.getElementById('load-button');
const fileInput = document.getElementById('file-input');
const saveButton = document.getElementById('save-button');
const themeSelect = document.getElementById('theme-select');
let todos = [];
let tabTodos = [];
let tempLi = '';
let tempTodo = {};
let limit = Infinity;

// col-mm(투입 M/M)의 "오늘 늘어난 양" 표시용: 마지막으로 Notion에 업로드된 시점의
// id별 month 값을 캐싱해둔다. 매일 퇴근 전 업로드하는 습관을 기준으로 삼아서,
// "어제 몇 시" 같은 별도 스냅샷 타이머 없이도 사실상 전날 마감 값과 비교할 수 있다.
let notionSavedMonthById = new Map();
// 로드되기 전(맵이 비어있을 뿐인지, 아직 안 가져온 건지 구분 안 되는 상태)에는
// diff를 계산하지 않는다 — 안 그러면 fetch가 끝나기 전 첫 렌더에서 모든 항목이
// "저장본에 없음"으로 잘못 해석돼 전부 (+n) 배지가 잠깐 떴다 사라지는 깜빡임이 생긴다.
let notionSavedMonthsLoaded = false;

// fetchNotionFiles와 달리 alert 없이 조용히 실패한다 — 이 값은 보조 표시(diff)일
// 뿐이라 네트워크 문제로 못 가져와도 전체 화면 로드를 방해하면 안 된다.
async function fetchNotionSavedTodosSilently(userId) {
	try {
		const res = await fetch(`/todos/${encodeURIComponent(userId)}`);
		if (!res.ok) return [];
		const data = await res.json();
		return Array.isArray(data.todos) ? data.todos : [];
	} catch (e) {
		console.error('notion saved todos(for mm diff) load failed:', e);
		return [];
	}
}

async function refreshNotionSavedMonths() {
	const list = await fetchNotionSavedTodosSilently(masterId);
	notionSavedMonthById = new Map(list.map((t) => [t.id, Number(t.month) || 0]));
	notionSavedMonthsLoaded = true;
}

// uploadLastDay(설정된 경우)로 업로드 때 실제로 Notion에 올라가는 기간과 똑같은
// 범위를 계산한다(getRecentTodos와 동일한 기준). 이 범위 밖의 오래된 항목은 애초에
// 업로드 대상이 아니라서 Notion 저장본에 "없는" 게 당연하므로, diff 비교 대상에서
// 제외해야 한다 — 안 그러면 오래전부터 있던 미변동 항목들이 전부 "신규 항목"처럼
// 보여서 (+전체값) 배지가 계속 달려 있게 된다.
function isWithinUploadWindow(dateStr) {
	if (!uploadLastDay || uploadLastDay <= 0) return true;
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	const startDate = new Date(today);
	startDate.setDate(startDate.getDate() - uploadLastDay);
	const endDate = new Date(today);
	endDate.setDate(endDate.getDate() + 30);
	const d = new Date(dateStr);
	return d >= startDate && d <= endDate;
}

// 업로드가 끝나면 방금 올린 내용이 곧 "마지막 Notion 저장본"이 되므로, 기준값을
// 새로 받아와 col-mm의 (+n) 표시를 지운다(업로드된 항목들은 오늘 변동분이 0이 됨).
document.addEventListener('todos:uploaded', () => {
	refreshNotionSavedMonths().then(() => {
		if (activeUser === masterId) {
			renderTodos(todos.slice(0, limit));
		}
	});
});

// 0.0625 단위(Ymonth input의 step)로 더하고 뺄 때 생기는 부동소수점 오차
// (예: 0.30000000000000004) 를 지운다.
function roundMM(n) {
	return Math.round(n * 10000) / 10000;
}

// Ctrl+Z 되돌리기용: 마지막으로 저장 성공한 시점의 todos 스냅샷(직렬화 문자열).
// saveTodos()가 새 값을 저장하기 "직전"에 이 값을 localStorage로 옮겨 undo 대상으로 삼고,
// 그 다음 이번에 저장하는 값으로 갱신한다.
let lastSavedSnapshot = null;
const UNDO_STORAGE_KEY = 'todoUndoSnapshot';

// 플래그(항목 마킹) 표시는 서버에 저장하지 않고 브라우저 localStorage에만 남긴다.
// 화면을 새로고침하거나 다른 뷰를 다녀와도 renderTodos()가 다시 그릴 때 이 목록을
// 기준으로 .flag 클래스를 복원한다.
const FLAG_STORAGE_KEY = 'todoFlaggedIds';

function getFlaggedIds() {
	try {
		const raw = localStorage.getItem(FLAG_STORAGE_KEY);
		return new Set(raw ? JSON.parse(raw) : []);
	} catch (e) {
		console.error('flag 목록 로드 실패:', e);
		return new Set();
	}
}

function saveFlaggedIds(idSet) {
	try {
		localStorage.setItem(FLAG_STORAGE_KEY, JSON.stringify([...idSet]));
	} catch (e) {
		console.error('flag 목록 저장 실패:', e);
	}
}

// users by config.json
let config, users, masterId, activeUser, fileID, uploadLastDay;

(async function () {
	await fetch('/masterUserId')
		.then((response) => response.json())
		.then((data) => {
			if (data.masterId) {
				masterId = data.masterId;
				console.log('Master ID:', masterId);
			} else {
				renderTodos(todos);
			}
		});

	await fetch('./config.json')
		.then((response) => response.json())
		.then((config) => {
			if (config && config.users && Array.isArray(config.users)) {
				// users를 사용하여 탭 생성 및 이벤트 처리
				users = config.users;
				if (config.limit && config.limit > 1) {
					limit = config.limit;
				}
				usersInit(users);
				initTopbarChrome();
				initLimitSegmented();
				renderTeamStatusCard();

				// 상단바 로고 텍스트 적용
				const logoEl = document.getElementById('topbar-logo');
				if (logoEl) logoEl.textContent = config.logoText || '';

				// theme css를 적용
				if (config.theme) {
					const link = document.createElement('link');
					link.rel = 'stylesheet';
					link.href = `./assets/${config.theme}`; // 테마에 맞는 CSS 파일 로드
					document.head.appendChild(link);
				}

				// 업로드 할 기간 설정
				if(config.uploadLastDay) {
					uploadLastDay = config.uploadLastDay;
				}
			}
		});

	themeSwitchInit();
})();

// 테마 선택 드롭다운 초기화
async function themeSwitchInit() {
	const select = themeSelect;
	if (!select) return;

	try {
		const res = await fetch('/themes');
		const data = await res.json();
		const current = (config && config.theme) || data.current || '';

		select.innerHTML = '';

		// 항상 로드되는 base (선택 불가)
		const baseOpt = document.createElement('option');
		baseOpt.value = data.base || 'style.css';
		baseOpt.textContent = `${data.base || 'style.css'} (base · always on)`;
		baseOpt.disabled = true;
		select.appendChild(baseOpt);

		// 테마 없이 base만 사용하는 상태 (Light)
		const lightOpt = document.createElement('option');
		lightOpt.value = '';
		lightOpt.textContent = 'Light (테마 없음)';
		select.appendChild(lightOpt);

		(data.themes || []).forEach((file) => {
			const opt = document.createElement('option');
			opt.value = file;
			opt.textContent = file;
			if (file === current) opt.selected = true;
			select.appendChild(opt);
		});

		// theme 가 비었거나 목록에 없으면 Light(테마 없음)를 선택 상태로 표시
		if (!current || !(data.themes || []).includes(current)) {
			lightOpt.selected = true;
		}

		select.addEventListener('change', async () => {
			const theme = select.value;
			try {
				const r = await fetch('/config/theme', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ theme }),
				});
				if (!r.ok) throw new Error(`status ${r.status}`);
				location.reload();
			} catch (e) {
				console.error('theme update failed:', e);
				alert('테마 변경에 실패했습니다.');
			}
		});

		initThemeGrid();
	} catch (e) {
		console.error('theme list load failed:', e);
	}
}

async function usersInit(users) {
	const tabs = document.querySelector('.tabs');
	users.forEach((user) => {
		if (user.active) {
			const tab = document.createElement('button');
			tab.classList.add('tab');
			tab.dataset.userId = user.id;
			tab.textContent = user.name;
			tabs.appendChild(tab);
			tab.addEventListener('click', () => {
				loadingInit();
				const userId = tab.dataset.userId;
				loadTodoData(userId);
				setMasterOnlyState(user.id == masterId);
			});
			if (user.id == masterId) {
				tab.classList.add('active');
				tab.click();
			}
		}
	});
}

// master 유저의 데이터에만 적용되는 컨트롤(등록 폼 / 업로드 / 데이터 관리)을
// 다른 유저 탭을 보는 동안에는 비활성화
function setMasterOnlyState(isMaster) {
	const form = document.querySelector('.js-toDoForm');
	const uploadBtn = document.getElementById('upload-button');
	const dataActions = document.querySelector('.data-actions');
	[form, uploadBtn, dataActions].forEach((el) => {
		if (el) el.classList.toggle('avoid', !isMaster);
	});
}

async function currentTabInit(userId) {
	const tabButtons = document.querySelectorAll('.tab');
	tabButtons.forEach((t) => {
		t.classList.remove('active');
		if (t.dataset.userId == userId) {
			t.classList.add('active');
		}
	});
}

async function loadTodoData(userId) {
	if (userId === masterId) {
		const response = await fetch(`./data/${userId}.json`);
		let todoData = await response.json();
		todoData.sort((a, b) => new Date(b.date) - new Date(a.date)); //sort by date
		activeUser = userId; // activeUser = userId;

		countingTodo(todoData)
		renderTodos(todoData.slice(0, limit));
		tabTodos = todoData;
		currentTabInit(userId);
		todos = todoData;
		loadingRemove();
		console.log(userId);
		// 새로고침 직후 첫 변경사항도 되돌릴 수 있도록, 로드 시점 상태를 기준으로 삼는다.
		lastSavedSnapshot = JSON.stringify(todoData);

		// col-mm "오늘 늘어난 양" 표시용 기준값을 백그라운드로 가져와서, 준비되면 다시
		// 그린다(초기 렌더를 이 네트워크 요청 때문에 늦추지 않으려고 fire-and-forget).
		refreshNotionSavedMonths().then(() => {
			if (activeUser === masterId) {
				renderTodos(todos.slice(0, limit));
			}
		});
	} else {
		const fileContent = await fetchNotionFiles(userId);
		// fetchNotionFiles는 로드 실패 시 (alert 후) null을 반환한다
		todos = (fileContent && fileContent.todos) || [];
		console.log(todos);
		activeUser = userId;
		countingTodo(todos);
		renderTodos(todos.slice(0, limit));
		tabTodos = todos;
		currentTabInit(userId);
		loadingRemove();
	}
}

function countingTodo(src) {
	let countTodo = src.length;
	let summaryCount = document.getElementById('count');
	summaryCount.innerHTML = `${countTodo}`
}

function getDateFromCreated(stamp){
	let unix_timestamp = stamp;
	var date = new Date(unix_timestamp * 1000);
	var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
	var month = months[date.getMonth()];
	var day = date.getDate();
	var hours = date.getHours();
	var minutes = "0" + date.getMinutes();
	var seconds = "0" + date.getSeconds();
	var formattedTime = month + '/' + day + ', ' + hours + ':' + minutes.substr(-2) + ':' + seconds.substr(-2);
	console.log(formattedTime);
}

function generateId() {
	return 'p' + Math.random().toString(36).substring(2, 15);
}

async function renderLimitTodos() {
	try {
		const response = await fetch(`./config.json`);
		const config = await response.json();
		const limit = config.limit || 100;
	} catch (error) {
		console.error('config.json 로드 에러');
	}
}

// 목록/편집-저장 뷰 두 곳에서 동일한 행 마크업을 쓰기 위한 공용 빌더.
// 노션 URL / 커밋 / M-M / detail 중 값이 없는 항목이 있어도 열이 항상 맞도록
// (grid-head 와 동일한 --row-cols 그리드에 맞춰) 빈 칸(placeholder)을 채운다.
function buildTodoRowHTML(todo, isMaster) {
	const hasUrl = !!(todo.url && todo.url !== 'undefined');
	const urlCell = hasUrl
		? `<a href="${todo.url}" class="url" title="${todo.url}" target="_blank">Notion</a>`
		: `<span class="col-empty">–</span>`;

	const hasCommit = !!todo.commit;
	const commitCell = hasCommit
		? `<span class="commit-text" onclick="copyString(this)" title="클릭하여 복사: ${todo.commit}">${todo.commit}</span>`
		: `<span class="col-empty">–</span>`;

	const hasMonth = todo.month !== undefined && todo.month !== null && todo.month !== '';
	let mmCell = hasMonth ? todo.month : '–';
	// master 본인 목록에서만, 마지막 Notion 업로드 대비 오늘 늘어난(또는 줄어든) 양을
	// "(+0.25)"/"(-0.25)"로 덧붙인다. Notion에 아예 없던(오늘 새로 만든) 항목은
	// 기준값을 0으로 보고 전체 값을 증가분으로 표시한다. 저장본을 아직 못 가져왔거나
	// (notionSavedMonthsLoaded) uploadLastDay 범위 밖이라 애초에 비교 대상이 아닌
	// 항목(isWithinUploadWindow)에는 diff를 표시하지 않는다.
	if (hasMonth && isMaster && notionSavedMonthsLoaded && isWithinUploadWindow(todo.date)) {
		const current = Number(todo.month) || 0;
		const saved = notionSavedMonthById.has(todo.id) ? notionSavedMonthById.get(todo.id) : 0;
		const diff = roundMM(current - saved);
		if (diff !== 0) {
			const sign = diff > 0 ? '+' : '-';
			const diffClass = diff > 0 ? 'inc' : 'dec';
			mmCell = `${todo.month} <span class="col-mm-diff ${diffClass}">(${sign}${Math.abs(diff)})</span>`;
		}
	}

	const hasDetail = !!(todo.detail || todo.commit);
	// 상세보기 버튼은 제목 글자 바로 뒤에 붙여서 보여준다. 실제 클릭 동작은
	// 부모인 .title(has-detail)에 달려 있고, 버튼 클릭도 이벤트 버블링으로 그대로 열린다.
	const detailBtn = hasDetail
		? `<button type="button" class="deploy-file" title="상세 보기"></button>`
		: '';
	const titleAttr = hasDetail ? ' class="title has-detail" onclick="deployView(this)"' : ' class="title"';

	let functionsHTML = '';
	if (isMaster) {
		const endBtn = todo.ended !== true
			? `<button class="end-button" data-id="${todo.id}" title="완료 처리"></button>`
			: '';
		functionsHTML += `
			${endBtn}
			<button class="edit-button" data-id="${todo.id}" title="편집"></button>
			<button class="delete-button" data-id="${todo.id}" title="삭제"></button>
		`;
	}

	// 드래그 핸들(순서/날짜 변경). position:absolute라 그리드 컬럼 흐름에 끼어들지
	// 않고, .fn-update가 있던 자리(날짜 왼쪽)에 겹쳐 보인다. 왼쪽부터 드래그 ->
	// 다음 날짜 -> 중요 표시 순서로 놓이도록 이 셋 중 가장 왼쪽에 위치한다.
	// master만 자신의 todos 배열을 재정렬/저장할 수 있으므로 master일 때만 렌더링한다.
	const dragHandle = isMaster
		? `<div class="drag-handle" draggable="true" title="드래그하여 순서/날짜 변경"><i></i><i></i><i></i></div>`
		: '';

	// "다음 날짜로 이동" 버튼(예전 .fn-update). 드래그 핸들과 중요 표시 사이에 겹쳐
	// 보이는 또 하나의 hover 아이콘이라, master의 재정렬 권한과 마찬가지로 master일
	// 때만 노출한다.
	const nextDateBtn = isMaster
		? `<button type="button" class="next-date" title="다음 날짜로 이동" onclick="moveToNextDate(this)">→</button>`
		: '';

	return `
		${dragHandle}
		${nextDateBtn}
		<button type="button" class="flag" title="중요 표시" onclick="toggleFlag(this)"></button>
		<span class="date">${todo.date ?? ''}</span>
		<span${titleAttr}>${todo.title ?? ''}${detailBtn}</span>
		<span class="col-mm${hasMonth ? '' : ' is-empty'}">${mmCell}</span>
		<div class="col-notion">${urlCell}</div>
		<div class="col-commit">${commitCell}</div>
		<p class="functions">${functionsHTML}</p>
		<div class="deploy"><pre>${todo?.detail ?? ''}</pre></div>
	`;
}

// 플래그 버튼: 업무 항목을 눈에 띄게 표시(토글)한다. 서버(config/todos)에는 저장하지
// 않고 localStorage(FLAG_STORAGE_KEY)에만 남겨서, 새로고침/다른 화면 이동 후에도
// renderTodos()가 복원할 수 있게 한다.
function toggleFlag(btn) {
	const li = btn.closest('.li');
	const id = li.getAttribute('id');
	const flagged = li.classList.toggle('flag');

	const ids = getFlaggedIds();
	if (flagged) {
		ids.add(id);
	} else {
		ids.delete(id);
	}
	saveFlaggedIds(ids);
}

// "다음 날짜로 이동": 날짜를 하루 뒤로 미룬다(예전 .fn-update와 동일한 동작).
// new Date('YYYY-MM-DD')는 UTC 자정으로 해석되므로 setUTCDate로 하루를 더해야
// 로컬 타임존에 따라 날짜가 하루씩 밀리는 걸 피할 수 있다.
function moveToNextDate(btn) {
	const li = btn.closest('.li');
	const id = li.getAttribute('id');
	const todo = todos.find((t) => t.id === id);
	if (!todo || !todo.date) return;

	const nextDate = new Date(todo.date);
	nextDate.setUTCDate(nextDate.getUTCDate() + 1);
	todo.date = nextDate.toISOString().slice(0, 10);

	countingTodo(todos);
	saveTodos();
	syncMasterAggregate();
	if (typeof mMonthInit !== 'undefined') {
		mMonthInit(todos);
	}
	renderTodos(todos);
}

function renderTodos(todos) {
	todoList.innerHTML = '';
	if (todos.length === 0) {
		todoList.innerHTML = '<p>No todo found.</p>';
	}
	todos.sort((a, b) => new Date(b.date) - new Date(a.date)); //sort by date

	const isMaster = masterId === activeUser;
	const flaggedIds = getFlaggedIds();

	todos.forEach((todo, index) => {
		const li = document.createElement('li');
		li.dataset.index = index; // 데이터셋에 index 저장 (수정 시 활용)
		li.classList.add('li');
		li.setAttribute('id', todo.id);

		if (todo.deploy && typeof todo.deploy !== 'undefined') {
			todo.detail = todo.deploy;
			delete todo.deploy;
		}
		if (todo.notion && typeof todo.notion !== 'undefined') {
			todo.url = todo.notion;
		}
		if (todo.ended === true) {
			li.classList.add('ended');
		}
		if (flaggedIds.has(todo.id)) {
			li.classList.add('flag');
		}

		li.innerHTML = buildTodoRowHTML(todo, isMaster);

		if (isMaster) {
			const editButton = li.querySelector('.edit-button');
			editButton.addEventListener('click', () => {
				bindEdit(todo);
			});
		}

		todoList.appendChild(li);
	});

	document.getElementById('Ydate').valueAsDate = new Date();
	applyTaskFilters();

	// 항상 켜져 있는 내장 기능(구 ui.js/month.js를 병합). config.plugins와 무관하게 항상 실행된다.
	keywordInit();
	dateColorize();
	markWeekStart();
	mMonthInit(todos);

	loadPlugins();
}

// 사용자 추가 플러그인: config.json의 plugins 배열에 assets/ 폴더 안의 스크립트
// 파일명을 적어두면 렌더마다 <script> 태그로 다시 불러와 실행한다(예전 방식 그대로 복원).
// 매번 다시 로드되므로, 플러그인 스크립트는 top-level let/const 대신 var나
// 즉시실행함수(IIFE)로 작성해야 재선언 오류 없이 안전하게 반복 실행된다.
function loadPlugins() {
	fetch('./config.json')
		.then((response) => response.json())
		.then((cfg) => {
			if (cfg && cfg.plugins && Array.isArray(cfg.plugins)) {
				cfg.plugins.forEach((plugin) => {
					const oldScript = document.querySelector(`script[src="./assets/${plugin}"]`);
					if (oldScript) {
						oldScript.remove(); // 기존 script 삭제
					}
					const script = document.createElement('script');
					script.src = `./assets/${plugin}`;
					document.head.appendChild(script);
				});
			}
		})
		.catch((e) => console.error('plugins 로드 실패:', e));
}

function bindEdit(obj) {
	const li = document.getElementById(obj.id);
	tempLi = li.innerHTML;
	tempTodo = obj;
	li.classList.add('edit');
	li.innerHTML = `
			<p class="date-title">
				<input type="date" class="edit-date" value="${obj.date}">
				<input type="text" class="edit-title" value="${obj.title}">
				<input type="number" step="0.0625" class="edit-month" value="${obj?.month ?? ''}" placeholder="퍼블리싱 M/M">
				<input type="text" class="edit-url" value="${obj?.url ?? ''}" placeholder="노션 URL">
				<input type="text" class="edit-commit" value="${obj?.commit ?? ''}" placeholder="커밋 키워드">
				<textarea class="edit-detail" rows="10">${obj?.detail ?? ''}</textarea>
			</p>
			<p class="functions">
				<label class="edit-ended-label">
					<input type="checkbox" class="edit-ended" ${obj.ended ? 'checked' : ''}>
					완료하기
				</label>
				<button class="save-button" onclick="editSave('${obj.id}')">저장</button>
				<button class="cancel-button" onclick="editCancel('${obj.id}')">취소</button>
				<button type="button" class="rollover-button" onclick="rolloverTodo('${obj.id}')">이월</button>
			</p>
		`;
}

// '이월' 버튼: 이번 달에 못 끝낸 업무를 완료 처리("(이월) " 접두어)하고,
// 같은 내용(제목/커밋 키워드)의 새 업무를 다음 달 1일자로 새로 등록한다.
// (노션 URL/M-M은 새 달에 새로 채우는 값이라 비워둔다)
function rolloverTodo(id) {
	const li = document.getElementById(id);
	const index = li.dataset.index;
	const editDate = li.querySelector('.edit-date').value;
	const editTitle = li.querySelector('.edit-title').value;
	const editDetail = li.querySelector('.edit-detail').value;
	const editMonth = li.querySelector('.edit-month').value;
	const editUrl = li.querySelector('.edit-url').value;
	const editCommit = li.querySelector('.edit-commit').value;

	if (!editDate) {
		alert('날짜가 없어 다음 달을 계산할 수 없습니다.');
		return;
	}
	if (!confirm('이 업무를 완료 처리하고, 다음 달 1일에 동일한 업무를 새로 등록할까요?')) {
		return;
	}

	// 새로 등록할 업무의 노션 주소를 입력받는다. confirm처럼 시스템 창(prompt)이면
	// 충분하고, 입력하지 않고 확인/취소해도 그냥 빈 값으로 넘어간다.
	const newUrl = prompt('새로운 노션 주소를 입력하세요');

	// 1) 원본 업무: 완료 처리 + 제목 앞에 "(이월) " 표시 (이미 이월된 건 중복으로 안 붙임)
	const rolledTitle = editTitle.startsWith('(이월) ') ? editTitle : '(이월) ' + editTitle;
	const rolledObj = {
		id,
		date: editDate,
		title: rolledTitle,
		detail: editDetail,
		ended: true,
		month: editMonth,
		url: editUrl,
		commit: editCommit,
	};
	todos[index] = removeEmptyKeys(rolledObj);

	// 2) 신규 업무: 원본 날짜 기준 "다음 달 1일". new Date(y, m, 1)에서 m은 원본 월(1~12,
	// 1-indexed) 값을 그대로 넣는데, Date 생성자의 month 인자는 0-indexed라 자동으로
	// "다음 달"이 되고, 12월이어도 연도가 자동으로 넘어간다 (UTC 변환 없이 로컬 값만 사용).
	const [y, m] = editDate.split('-').map(Number);
	const nextMonth = new Date(y, m, 1);
	const nextMonthNum = nextMonth.getMonth() + 1;
	const nextDateStr = `${nextMonth.getFullYear()}-${String(nextMonthNum).padStart(2, '0')}-01`;

	// 제목에 "{8월}"처럼 중괄호로 감싼 "N월" 표기가 있으면, 새 업무 제목에서는
	// 다음 달 숫자로 바꿔준다(예: "{8월}" -> "{9월}").
	const nextTitle = editTitle.replace(/\{(\d{1,2})월\}/g, `{${nextMonthNum}월}`);

	const newTodo = {
		id: generateId(),
		date: nextDateStr,
		title: nextTitle, // "(이월)" 접두어 없는 원래 제목 + "{N월}" 표기는 다음 달로 갱신
		detail: editDetail, // 기존 항목의 detail을 그대로 이어받는다
		commit: editCommit,
		url: newUrl ? newUrl.trim() : '',
		ended: false,
	};
	todos.unshift(removeEmptyKeys(newTodo));

	countingTodo(todos);
	saveTodos();
	syncMasterAggregate();
	if (typeof mMonthInit !== 'undefined') {
		mMonthInit(todos);
	}
	renderTodos(todos);
}

// Save 버튼 클릭 이벤트
function editSave(id) {
	const li = document.getElementById(id);
	const index = li.dataset.index;
	const editID = li.getAttribute('id');
	const editDate = li.querySelector('.edit-date').value;
	const editTitle = li.querySelector('.edit-title').value;
	const editDetail = li.querySelector('.edit-detail').value;
	const editEnded = li.querySelector('.edit-ended').checked;
	const editMonth = li.querySelector('.edit-month').value;
	const editUrl = li.querySelector('.edit-url').value;
	const editCommit = li.querySelector('.edit-commit').value;

	let newObj = {
		id: editID,
		date: editDate,
		title: editTitle,
		detail: editDetail,
		ended: editEnded,
		month: editMonth,
		url: editUrl,
		commit: editCommit,
	};
	todos[index] = removeEmptyKeys(newObj);

	saveTodos(); // 서버에 저장
	syncMasterAggregate();
	if (typeof mMonthInit !== 'undefined') {
		mMonthInit(todos);
	}
	// renderTodos()가 #todo-list 전체를 새로 그리므로 이 li에 대한 수동 갱신은 불필요
	renderTodos(todos); // 화면 다시 렌더링
}

function editCancel(id) {
	const li = document.getElementById(id);
	li.classList.remove('edit');
	li.innerHTML = tempLi;

	const editButton = li.querySelector('.edit-button');
	editButton.addEventListener('click', function () {
		bindEdit(tempTodo);
	});
}

function saveTodos() {
	// 이번에 저장하려는 값(todos)으로 덮어쓰기 "직전"에, 마지막으로 저장에 성공했던
	// 값을 undo 대상으로 localStorage에 옮겨둔다. (최초 저장 전이라 lastSavedSnapshot이
	// 없으면 되돌릴 이전 상태가 없다는 뜻이므로 건너뛴다)
	if (lastSavedSnapshot !== null) {
		try {
			localStorage.setItem(UNDO_STORAGE_KEY, lastSavedSnapshot);
		} catch (e) {
			console.error('undo 스냅샷 저장 실패:', e);
		}
	}
	lastSavedSnapshot = JSON.stringify(todos);
	saveButton.click();
}

// Ctrl+Z(맥은 Cmd+Z): 확인창을 띄우고, 확인하면 마지막 저장 이전 상태로 되돌린다.
document.addEventListener('keydown', (e) => {
	if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) return;

	// 입력 필드(제목/상세/편집 인풋 등)에서는 브라우저 기본 텍스트 되돌리기를 살려둔다.
	const tag = e.target.tagName;
	if (tag === 'INPUT' || tag === 'TEXTAREA') return;

	// master 데이터만 이 앱에서 수정/저장하므로, 다른 팀원 탭을 보고 있을 땐 대상이 없다.
	if (activeUser !== masterId) return;

	e.preventDefault();

	const snapshot = localStorage.getItem(UNDO_STORAGE_KEY);
	if (!snapshot) {
		alert('되돌릴 이전 저장 기록이 없습니다.');
		return;
	}

	if (confirm('바로 직전에 저장된 상태로 되돌릴까요?')) {
		try {
			todos = JSON.parse(snapshot);
		} catch (err) {
			console.error('undo 스냅샷 파싱 실패:', err);
			alert('되돌리기에 실패했습니다. 저장된 데이터가 손상되었습니다.');
			return;
		}
		countingTodo(todos);
		renderTodos(todos);
		saveTodos();
	}
});
function removeEmptyKeys(obj) {
	for (let key in obj) {
		if (obj.hasOwnProperty(key)) {
			if (obj[key] === '' || obj[key] === null) {
				delete obj[key];
			}
		}
	}
	return obj;
}
addButton.addEventListener('click', () => {
	const newTodo = {
		id: generateId(),
		title: todoTitle.value,
		detail: todoDetail.value,
		date: todoDate.value,
		url: todoUrl.value,
		commit: todoCommit.value,
		month: todoMonth.value,
		ended: false, // 완료 여부 (기본값: false)
	};
	if (!newTodo.title) {
		alert('제목을 입력해 주세요');
		return;
	}
	if (!newTodo.date) {
		alert('날짜가 없습니다. 리스트 맨 하단에 추가됩니다.');
	}
	const newTodoNEW = removeEmptyKeys(newTodo);
	todos.unshift(newTodoNEW);
	countingTodo(todos)
	renderTodos(todos);
	saveTodos();
	syncMasterAggregate();
	todoTitle.value = '';
	todoDetail.value = '';
	todoUrl.value = '';
	todoCommit.value = '';
	todoMonth.value = '';
});

// "노션 정보로 입력하기": 업무 페이지마다 Notion 연동(integration)을 공유해줄 수
// 없어서, 서버가 Notion API로 조회하는 대신 사용자가 이미 로그인해서 보고 있는
// 노션 페이지에서 북마클릿으로 제목/담당자를 클립보드에 복사해두고 여기서 읽는다.
const NOTION_BOOKMARKLET_SOURCE = `(function () {
  function findTitle() {
    var el = document.querySelector('[placeholder="새 페이지"]');
    if (el && el.textContent.trim()) return el.textContent.trim();
    return (document.title || '').replace(/\\s*[-|–—]\\s*Notion\\s*$/i, '').trim();
  }
  function findPropertyValue(label) {
    function pickName(valueEl) {
      var names = Array.prototype.map.call(valueEl.querySelectorAll('.notranslate'), function (n) {
        return n.textContent.trim();
      }).filter(Boolean);
      if (names.length) return names[0];
      return valueEl.textContent.trim();
    }

    var labelLeaves = Array.prototype.filter.call(document.querySelectorAll('div, span'), function (el) {
      return el.children.length === 0 && el.textContent.trim() === label;
    });

    // 라벨(담당자_기획)과 값은 형제가 아니라 같은 role="row" 아래 서로 다른 셀에
    // 들어있고, 사람 이름은 아바타 이니셜과 달리 .notranslate 안에 렌더링된다.
    for (var i = 0; i < labelLeaves.length; i++) {
      var row = labelLeaves[i].closest('[role="row"]');
      var valueEl = row && row.querySelector('[data-testid="property-value"]');
      if (valueEl) {
        var name = pickName(valueEl);
        if (name) return name;
      }
    }

    // role="row"/data-testid가 없는 레이아웃을 위한 폴백: 라벨에서 위로 올라가며
    // 텍스트가 라벨보다 길어지는 지점(값이 같이 잡히는 조상)을 찾는다.
    for (var j = 0; j < labelLeaves.length; j++) {
      var node = labelLeaves[j];
      for (var depth = 0; depth < 10 && node; depth++) {
        var text = node.textContent.trim();
        if (text.length > label.length) {
          var rest = text.slice(text.indexOf(label) + label.length).trim();
          if (rest) return rest;
        }
        node = node.parentElement;
      }
    }
    return '';
  }
  // 이름이 "제이(김정기)"처럼 괄호를 포함하면 괄호 안 내용을 실제 이름으로 쓴다.
  function extractParenName(raw) {
    var m = raw && raw.match(/\\(([^)]+)\\)/);
    return m ? m[1].trim() : (raw || '').trim();
  }
  var payload = {
    source: 'notion-import-bookmarklet',
    url: location.href,
    title: findTitle(),
    assignee: extractParenName(findPropertyValue('담당자_기획')),
  };
  navigator.clipboard.writeText(JSON.stringify(payload)).then(function () {
    alert('복사됨\\n제목: ' + payload.title + '\\n담당자: ' + (payload.assignee || '(없음)') + '\\n\\nTo-do 페이지에서 "노션 정보로 입력하기" 버튼을 다시 눌러주세요.');
  }, function (err) {
    alert('클립보드 복사 실패: ' + err.message);
  });
})();`;

function showNotionBookmarkletGuide() {
	const layer = `
		<div class="layer">
			<div class="cont">
				<div class="commit">노션 정보 가져오기 북마클릿 설치</div>
				<div class="str">
					<p>클립보드에서 노션 페이지 정보를 찾지 못했습니다. 아래 링크를 즐겨찾기 모음으로 드래그해서 북마클릿으로 등록한 뒤, 노션 페이지를 열고 클릭하세요. 제목/담당자가 클립보드에 복사되면 이 화면으로 돌아와 "노션 정보로 입력하기" 버튼을 다시 누르면 됩니다.</p>
					<p><a id="notion-bookmarklet-link" draggable="true" style="display:inline-block; padding:6px 12px; border-radius:var(--button-radius); background:var(--point-2); color:#fff; font-weight:700; cursor:grab;">📋 노션 정보 가져오기</a></p>
					<p>드래그가 안 되면 즐겨찾기를 하나 추가한 뒤 주소를 아래 코드로 바꿔주세요.</p>
					<pre id="notion-bookmarklet-source" style="white-space:pre-wrap; word-break:break-word; font-size:12px;"></pre>
				</div>
			</div>
		</div>
	`;
	document.documentElement.insertAdjacentHTML('beforeend', layer);
	document.querySelector('.layer .cont').addEventListener('click', function (e) {
		e.preventDefault();
	});

	// href는 문자열 보간이 아니라 프로퍼티로 대입해야 따옴표/특수문자 이스케이프를
	// 신경 쓸 필요가 없다. 이 링크는 드래그해서 쓰는 용도라 클릭 시 실행은 막는다.
	const link = document.getElementById('notion-bookmarklet-link');
	const bookmarkletHref = 'javascript:' + encodeURIComponent(NOTION_BOOKMARKLET_SOURCE);
	link.href = bookmarkletHref;
	link.addEventListener('click', (e) => e.preventDefault());
	document.getElementById('notion-bookmarklet-source').textContent = bookmarkletHref;
}

const notionImportBtn = document.getElementById('notion-import-btn');
if (notionImportBtn) {
	notionImportBtn.addEventListener('click', async () => {
		let clipboardText = '';
		try {
			clipboardText = await navigator.clipboard.readText();
		} catch (e) {
			console.error('clipboard read failed:', e);
			showNotionBookmarkletGuide();
			return;
		}

		let data = null;
		try {
			data = JSON.parse(clipboardText);
		} catch (e) {
			data = null;
		}

		// 클립보드 내용이 북마클릿이 복사한 것이 아니면(형식이 다르거나 그냥 다른 걸
		// 복사해둔 상태라면) 설치 안내를 띄운다.
		if (!data || data.source !== 'notion-import-bookmarklet') {
			showNotionBookmarkletGuide();
			return;
		}

		todoUrl.value = data.url || '';

		// 제목 속 대괄호는 소괄호로 바꾼다("[디자인]" -> "(디자인)") — 이 앱에서
		// 제목 맨 앞 대괄호를 키워드 구분자로 쓰기 때문에 겹치면 안 된다.
		const safeTitle = (data.title || '').replace(/\[/g, '(').replace(/\]/g, ')');
		todoTitle.value = data.assignee ? `[${data.assignee}] ${safeTitle}` : safeTitle;
	});
}

todoList.addEventListener('click', (event) => {
	if (event.target.classList.contains('delete-button')) {
		var result = confirm('Want to delete?');
		if (result) {
			const id = event.target.dataset.id;
			todos = todos.filter((todo) => todo.id !== id);

			const index = document.getElementById(id).dataset.index;
			const liToRemove = document.querySelector(`li[data-index="${index}"]`);
			if (liToRemove) {
				liToRemove.remove();
			}
			updateIndexes(); // 삭제 후 남은 `li`들의 data-index 업데이트

			// 삭제된 업무의 플래그 기록도 localStorage에서 함께 정리
			const flaggedIds = getFlaggedIds();
			if (flaggedIds.delete(id)) {
				saveFlaggedIds(flaggedIds);
			}
			saveTodos();
			syncMasterAggregate();
			if (typeof mMonthInit !== 'undefined') {
				mMonthInit(todos);
			}
			countingTodo(todos)
		}
	}
});

function updateIndexes() {
	const listItems = document.querySelectorAll('.li');
	listItems.forEach((li, newIndex) => {
		li.setAttribute('data-index', newIndex);
	}); // localStorage의 todos 배열도 인덱스 업데이트
	//----------------- let todos = JSON.parse(localStorage.getItem('todos')) || [];
	//------------------ localStorage.setItem('todos', JSON.stringify(todos));
}

todoList.addEventListener('click', (event) => {
	if (event.target.classList.contains('end-button')) {
		var result = confirm('Want to Finish?');
		if (result) {
			const id = event.target.dataset.id;
			const todo = todos.find((todo) => todo.id === id);
			if (todo) {
				todo.ended = true;
				console.log(`ID: ${id} 완료 처리됨`, todo);
			}
			saveTodos();
			syncMasterAggregate();
			// updateIndexes();
			renderTodos(todos);
		}
	}
});

loadButton.addEventListener('click', () => {
	fileInput.click();
});
fileInput.addEventListener('change', (event) => {
	const file = event.target.files[0];
	const reader = new FileReader();
	reader.onload = (e) => {
		try {
			const loadedTodos = JSON.parse(e.target.result);
			todos = loadedTodos;
			saveTodos();
			syncMasterAggregate();
			renderTodos(todos);
		} catch (error) {
			console.error('Error loading JSON file:', error);
			alert('Invalid JSON file.');
		}
	};
	reader.readAsText(file);
});
saveButton.addEventListener('click', (e) => {
	todos.sort((a, b) => new Date(b.date) - new Date(a.date)); //sort by date
	fetch('/save', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({ todos }),
	})
		.then((response) => response.json())
		.then((data) => {
			console.log('Todos saved:', data);
			checkMotion(e);
		});
});

// UI
function checkMotion(event) {
	const button = event.target;
	let check = document.getElementById('save-check');
	if (check === null) {
		check = document.createElement('i');
		check.id = 'save-check';
		button.appendChild(check);
		void check.offsetWidth;
		check.classList.add('motion');
	} else {
		check.remove();
	}
}

// 버튼 내 로딩
function fnLoadingInButton(obj) {
	let target;
	if (!obj) { return; }
	if (obj instanceof HTMLElement) {
		target = obj;
	} else if (typeof obj === 'string') {
		target = document.querySelector(obj);
	}
	const html = `<span class="loading-in-button"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>`;
	target.insertAdjacentHTML('beforeend', html);
}

const findDetail = document.getElementById('find_string');
findDetail.addEventListener('click', function () {
	var query = document.getElementById('find_file_string').value;
	findFiles(query);
});

function loadingInit() {
	const l = document.getElementById('loading');
	if (l === null) {
		const l = document.createElement('div');
		l.classList.add('loading');
		document.body.appendChild(l);
	}
}
function loadingRemove() {
	const l = document.querySelector('.loading');
	if (l !== null) {
		l.remove();
	}
}

function findFiles(string) {
	var find = string;
	var result = [];
	todos.forEach(function (item) {
		if (item.detail?.indexOf(find) > -1) {
			result.push(item.id);
		}
	});
	if (result.length > 0) {
		var li = document.querySelectorAll('.li');
		li.forEach(function (item) {
			if (result.indexOf(item.id) > -1) {
				const deployElement = item.querySelector('.deploy');
				deployElement.style.display = 'block';
				if (deployElement) {
					deployElement.innerHTML = deployElement.innerHTML.replace(string, `<span class="key-string">${string}</span>`);
				}
			} else {
				item.style.display = 'none';
			}
		});
	} else {
		alert('Can not find "' + string + '"');
	}
}

async function fetchNotionFiles(userId) {
  try {
    const res = await fetch(`/todos/${encodeURIComponent(userId)}`, {
      method: 'GET',
    });

    if (!res.ok) {
      alert(`로드 실패: ${res.status}`);
      return null;
    }

    const data = await res.json();
    // data 형태: { user: '20202222', todos: [ {...}, {...} ] }

    return data;
  } catch (err) {
    console.error(err);
    alert('네트워크 오류 (GET)');
    return null;
  }
}


async function updateNotionFile(userId, todos) {
  try {
    const res = await fetch(`/todos/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ todos }),
    });

    if (!res.ok) {
      // 서버가 내려주는 실제 실패 사유(Notion 쪽 에러 메시지 등)를 그대로 보여준다.
      // 이게 뜨면 Notion에 실제로 반영이 안 된 것이므로, Sync 화면에 "업로드 기록 없음"이
      // 뜨는 것도 정상 — 마지막 업로드가 실제로 성공한 적이 없다는 뜻이다.
      let details = '';
      try {
        const errBody = await res.json();
        details = errBody?.details ? `\n${errBody.details}` : '';
      } catch (e) {}
      alert(`저장 실패: ${res.status}${details}`);
      return false;
    }

    const data = await res.json();
    console.log('update result:', data);
    return true;
  } catch (err) {
    console.error(err);
    alert('네트워크 오류 (PUT)');
    return false;
  }
}

document.getElementById('copy-button').addEventListener('click', async (e) => {
	try {
		const fileName = `${activeUser}.json`; // 파일명
		const fileContent = JSON.stringify(todos, null, 2); // 파일 내용

		// 클립보드에 파일 내용 복사
		await navigator.clipboard.writeText(fileContent);
		checkMotion(e);
	} catch (error) {
		console.error('Error copying file content to clipboard:', error);
	}
});

function formatDateYYYYMMDD(d) {
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, '0');
	const dd = String(d.getDate()).padStart(2, '0');
	return `${yyyy}${mm}${dd}`;
}

function formatTimeHHMM(d) {
	const hh = String(d.getHours()).padStart(2, '0');
	const mm = String(d.getMinutes()).padStart(2, '0');
	return `${hh}:${mm}`;
}

// 설정 화면의 "JSON 다운로드" 버튼: 실제 파일로 다운로드한다.
// (#save-button 은 saveTodos()가 내부적으로 서버에 자동 저장할 때만 쓰는 숨김 버튼이라 별도로 둔다)
const downloadButton = document.getElementById('download-button');
if (downloadButton) {
	downloadButton.addEventListener('click', (e) => {
		const dateStr = formatDateYYYYMMDD(new Date());
		const fileName = `${activeUser}_${dateStr}.json`;
		const blob = new Blob([JSON.stringify(todos, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = fileName;
		document.body.appendChild(a);
		a.click();
		a.remove();
		URL.revokeObjectURL(url);
		checkMotion(e);
	});
}

// document.getElementById('upload-button').addEventListener('click', async () => {
document.documentElement.addEventListener('click', async (event) => {
	// 버튼 안의 <span> 텍스트를 클릭하면 event.target이 span이 되어
	// classList.contains('upload-button')이 false가 되던 문제를 closest()로 수정
	const uploadTarget = event.target.closest('.upload-button');
	if (uploadTarget) {
		// try {
		fnLoadingInButton(uploadTarget);

		let uploadTodo = todos;
		if(uploadLastDay > 0){
			uploadTodo = getRecentTodos(todos, uploadLastDay);
		}

		const charLen = JSON.stringify({ uploadTodo }).length;
		console.log('json 글자 수가 '+ charLen + ' 입니다.');
		const info = document.querySelector('#last-upload-info');
		info.innerHTML = '(업로드 된 문자 수: '+ charLen +')';

		if(charLen > 20000) {
			alert('json 글자 수가 '+ charLen + ' 입니다. config에서 "uploadLastDay" 값을 변경해 주세요. 일단 오늘은 올려드리겠습니다.')
		}
		const ok = await updateNotionFile(masterId, uploadTodo);
		console.log(ok);
		document.querySelector('.loading-in-button').remove();
		checkMotion(event);
		if (ok) {
			lastSyncAt = new Date();
			info.innerHTML = '(문자 수: '+ charLen +' · '+ formatTimeHHMM(lastSyncAt) +' 업로드됨)';
			document.dispatchEvent(new CustomEvent('todos:uploaded'));
		}

		// } catch (error) {
		// 	document.getElementById('result').textContent = `오류: ${error.message}`;
		// }
	}
});

function getRecentTodos(todoJson, day) {
  const today = new Date();
  today.setHours(0, 0, 0, 0); // 시간 제거 (날짜만 비교)

  // today 기준 day일 전 날짜 계산
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - day);

  // today 기준 30일 후 날짜 (상한)
  const endDate = new Date(today);
  endDate.setDate(endDate.getDate() + 30);

  return todoJson.filter(todo => {
    const todoDate = new Date(todo.date);
    todoDate.setHours(0, 0, 0, 0); // 시간 제거

    // startDate 이후의 모든 날짜를 포함 (과거 day일 + 오늘 + 미래)
    return todoDate >= startDate && todoDate < endDate;;
  });
}

/* =========================================================================
   ERP 콘솔 셸: 뷰 라우팅 / 상단바 / 팀·동기화·리포트 뷰 / 설정 컨트롤
   기존 todos/masterId/activeUser/users 전역 변수와 saveTodos/renderTodos/
   fetchNotionFiles/updateNotionFile/checkMotion/fnLoadingInButton 등
   기존 함수를 그대로 재사용한다 (script.js 상단 로직은 수정하지 않음).
   ========================================================================= */

let allUsersTodos = {};
let allUsersLoadedOnce = false;
let lastSyncAt = null;

// master 는 로컬 data/{id}.json, 그 외는 Notion API 에서 읽어온다 (loadTodoData와 동일한 규칙).
// 백그라운드 집계용이므로 fetchNotionFiles와 달리 실패해도 alert 없이 조용히 빈 배열을 반환한다.
async function fetchUserTodosRaw(userId) {
	try {
		if (userId === masterId) {
			const res = await fetch(`./data/${userId}.json`);
			if (!res.ok) return [];
			return await res.json();
		}
		const res = await fetch(`/todos/${encodeURIComponent(userId)}`);
		if (!res.ok) return [];
		const data = await res.json();
		return (data && data.todos) || [];
	} catch (e) {
		console.error('fetchUserTodosRaw error:', userId, e);
		return [];
	}
}

async function loadAllUsersTodos(force) {
	if (allUsersLoadedOnce && !force) return allUsersTodos;
	const activeUsers = (users || []).filter((u) => u.active);
	const entries = await Promise.all(
		activeUsers.map(async (u) => [u.id, await fetchUserTodosRaw(u.id)])
	);
	allUsersTodos = Object.fromEntries(entries);
	allUsersLoadedOnce = true;
	return allUsersTodos;
}

// master 본인 데이터가 로컬에서 바뀔 때(추가/수정/삭제/완료/불러오기)마다
// 팀 현황 캐시를 다시 fetch하지 않고 그 자리에서 갱신한다
function syncMasterAggregate() {
	if (masterId) {
		allUsersTodos[masterId] = todos;
	}
	renderTeamStatusCard();
}

function memberColor(user) {
	return user.id === masterId ? 'var(--point-2)' : '#8b93a5';
}

function currentMonthKey() {
	const d = new Date();
	return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

// offset=0 -> 이번 달, -1 -> 지난 달, +1 -> 다음 달 식의 "YYYY-MM" 키
function monthKeyFromOffset(offset) {
	const now = new Date();
	const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
	return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

function monthKeyOf(dateStr) {
	const d = new Date(dateStr);
	if (isNaN(d)) return null;
	return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

// "YYYY-MM" -> "YY.MM" (연도가 바뀌어도 같은 달 숫자가 겹쳐 보이지 않도록 연도를 함께 표시)
function formatMonthLabel(monthKey) {
	return monthKey.slice(2).replace('-', '.');
}

// 오늘 기준 "YYYY-MM" 키를 과거 → 최근 순으로 n개 생성 (이번 달 포함).
// 데이터에 미래 날짜가 섞여 있어도 항상 오늘을 기준으로 한 고정된 달 목록을 쓰기 위함.
function getLastNMonthKeys(n) {
	const now = new Date();
	const keys = [];
	for (let i = n - 1; i >= 0; i--) {
		const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
		keys.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
	}
	return keys;
}

function sumMonthValue(list, monthKey) {
	return list
		.filter((t) => t.month && monthKeyOf(t.date) === monthKey)
		.reduce((sum, t) => sum + (parseFloat(t.month) || 0), 0);
}

// 제목의 [키워드, 키워드] 표기에서 키워드 배열 추출 (ui.js의 keywordInit과 동일한 규칙)
function extractKeywords(title) {
	const out = [];
	if (!title) return out;
	const matches = title.match(/\[([^\]]*)\]/g) || [];
	matches.forEach((m) => {
		m.slice(1, -1).split(',').forEach((k) => {
			const key = k.trim();
			if (key) out.push(key);
		});
	});
	return out;
}

function timeAgo(date) {
	const sec = Math.max(1, Math.round((Date.now() - date.getTime()) / 1000));
	if (sec < 60) return `${sec}초 전`;
	const min = Math.round(sec / 60);
	if (min < 60) return `${min}분 전`;
	const hr = Math.round(min / 60);
	return `${hr}시간 전`;
}

/* ---------------------- 뷰 라우팅 (Task/Team/Sync/Reports/설정) ---------------------- */
function initViewRouting() {
	const rail = document.getElementById('rail');
	if (!rail) return;
	rail.addEventListener('click', (e) => {
		const btn = e.target.closest('.rail-item');
		if (!btn) return;
		switchView(btn.dataset.view);
	});
	switchView('task');
}

function switchView(view) {
	document.querySelectorAll('.rail-item').forEach((b) => {
		b.classList.toggle('active', b.dataset.view === view);
	});
	document.querySelectorAll('.view[data-view-panel]').forEach((sec) => {
		sec.hidden = sec.dataset.viewPanel !== view;
	});
	if (view === 'team') renderTeamView();
	if (view === 'sync') renderSyncView();
	if (view === 'reports') renderReportsView();
	if (view === 'rest') renderRestView();
}

/* ---------------------- 상단바 (아바타 / 연동 상태 점 / 검색) ---------------------- */
async function initTopbarChrome() {
	const avatar = document.getElementById('topbar-avatar');
	const status = document.getElementById('topbar-status');
	const search = document.getElementById('topbar-search');

	const masterUser = (users || []).find((u) => u.id === masterId);
	if (avatar && masterUser) {
		avatar.textContent = masterUser.name.charAt(0);
	}

	try {
		const cfg = await (await fetch('./config.json')).json();
		const connected = !!(cfg.notionID && cfg.notionAPI);
		if (status) {
			status.classList.toggle('connected', connected);
			status.classList.toggle('disconnected', !connected);
			status.title = connected ? 'Notion 연동됨' : 'Notion 연동 안됨 (config.json 확인 필요)';
		}
	} catch (e) {
		console.error('topbar status check failed:', e);
	}

	if (search) {
		search.addEventListener('input', applyTaskFilters);
	}

	initTaskStatusFilters();

	document.addEventListener('todos:uploaded', () => {
		if (document.getElementById('view-sync') && !document.getElementById('view-sync').hidden) {
			renderSyncView();
		}
	});
}

/* ---------------------- 업무 리스트: 전체/진행중/완료 필터 + 검색 ---------------------- */
let taskStatusFilter = 'all'; // 'all' | 'active' | 'done'

function initTaskStatusFilters() {
	const wrap = document.getElementById('task-status-filters');
	if (!wrap) return;
	wrap.addEventListener('click', (e) => {
		const btn = e.target.closest('button[data-status-filter]');
		if (!btn) return;
		taskStatusFilter = btn.dataset.statusFilter;
		wrap.querySelectorAll('button[data-status-filter]').forEach((b) => {
			b.classList.toggle('chip-active', b === btn);
		});
		applyTaskFilters();
	});
}

// 상태 필터(전체/진행중/완료) + 상단 검색어를 함께 적용한다.
// renderTodos()가 목록을 새로 그릴 때마다 다시 호출되어야 필터 상태가 유지된다.
function applyTaskFilters() {
	const search = document.getElementById('topbar-search');
	const query = (search ? search.value : '').trim().toLowerCase();
	document.querySelectorAll('#todo-list .li').forEach((li) => {
		const matchesStatus =
			taskStatusFilter === 'done' ? li.classList.contains('ended') :
			taskStatusFilter === 'active' ? !li.classList.contains('ended') :
			true;
		let matchesQuery = true;
		if (query) {
			const text = (li.querySelector('.title')?.textContent || '').toLowerCase();
			const detail = (li.querySelector('.deploy')?.textContent || '').toLowerCase();
			matchesQuery = text.includes(query) || detail.includes(query);
		}
		li.style.display = (matchesStatus && matchesQuery) ? '' : 'none';
	});
}

/* ---------------------- Task 뷰 사이드바: 팀 현황 카드 ---------------------- */
async function renderTeamStatusCard() {
	const body = document.getElementById('team-status-body');
	if (!body) return;
	if (!allUsersLoadedOnce) {
		body.innerHTML = '<p class="muted-note">불러오는 중…</p>';
	}
	const map = await loadAllUsersTodos();
	body.innerHTML = '';
	(users || []).filter((u) => u.active).forEach((u) => {
		const list = map[u.id] || [];
		const openCount = list.filter((t) => !t.ended).length;
		const row = document.createElement('div');
		row.className = 'member-row';
		row.innerHTML = `
			<div class="member-avatar" style="background:${memberColor(u)}">${u.name.charAt(0)}</div>
			<div class="member-name">${u.name}${u.id === masterId ? ' <span class="member-role">· master</span>' : ''}</div>
			<div class="member-count">${openCount}건</div>
		`;
		body.appendChild(row);
	});
}

/* ---------------------- Team 뷰 ---------------------- */
async function renderTeamView() {
	const summaryEl = document.getElementById('team-summary');
	const gridEl = document.getElementById('team-grid');
	const descEl = document.getElementById('team-department-desc');
	if (!summaryEl || !gridEl) return;
	gridEl.innerHTML = '<p class="muted-note">불러오는 중…</p>';

	const activeUsers = (users || []).filter((u) => u.active);
	const dept = activeUsers[0] && activeUsers[0].department;
	if (descEl && dept) descEl.textContent = `${dept} 소속 팀원과 업무 현황입니다.`;

	const map = await loadAllUsersTodos();
	const monthKey = currentMonthKey();

	let totalMM = 0;
	const perUser = activeUsers.map((u) => {
		const list = map[u.id] || [];
		const openCount = list.filter((t) => !t.ended).length;
		const mm = sumMonthValue(list, monthKey);
		totalMM += mm;
		return { user: u, openCount, mm };
	});

	summaryEl.innerHTML = `
		<div class="stat-card"><div class="stat-label">전체 팀원</div><div class="stat-value">${activeUsers.length}</div></div>
		<div class="stat-card"><div class="stat-label">활성 인원</div><div class="stat-value success">${activeUsers.length}</div></div>
		<div class="stat-card"><div class="stat-label">이번 달 총 M/M</div><div class="stat-value accent">${totalMM.toFixed(2)}</div></div>
	`;

	gridEl.innerHTML = '';
	perUser.forEach(({ user, openCount, mm }) => {
		const card = document.createElement('div');
		card.className = 'member-card';
		card.innerHTML = `
			<div class="member-card-head">
				<div class="member-card-avatar" style="background:${memberColor(user)}">${user.name.charAt(0)}</div>
				<div class="member-card-info">
					<div class="member-card-name">${user.name}</div>
					<div class="member-card-meta">${user.department || ''}${user.role ? ' · ' + user.role : ''}</div>
				</div>
				<div class="member-card-dot${user.active ? '' : ' inactive'}"></div>
			</div>
			<div class="member-card-stats">
				<div><div class="member-card-stat-label">진행중 업무</div><div class="member-card-stat-value">${openCount}건</div></div>
				<div><div class="member-card-stat-label">이번 달 M/M</div><div class="member-card-stat-value accent">${mm.toFixed(2)}</div></div>
			</div>
		`;
		gridEl.appendChild(card);
	});
}

/* ---------------------- Notion Sync 뷰 ---------------------- */
// 유저별 "마지막 업로드 시각"은 서버(data/sync-meta.json)에 영속 저장되어 있어
// 페이지를 새로고침하거나 다시 접속해도 남아있다. (이전엔 메모리 변수 lastSyncAt만
// 썼는데, 그 값은 새로고침하면 사라져서 항상 "기록 없음"으로 보이는 문제가 있었다)
async function fetchSyncMeta() {
	try {
		return await (await fetch('/sync-meta')).json();
	} catch (e) {
		console.error('sync-meta load failed:', e);
		return {};
	}
}

// Notion이 실제로 관리하는 페이지별 마지막 수정 시각. sync-meta(이 서버를 통해
// 업로드했을 때만 기록됨, master만 해당)와 달리 팀원이 어떤 경로로 Notion 값을
// 갱신했든 정확히 반영되므로 이걸 우선 사용한다.
async function fetchNotionStatus() {
	try {
		const res = await fetch('/notion-status');
		if (!res.ok) return {};
		return await res.json();
	} catch (e) {
		console.error('notion-status load failed:', e);
		return {};
	}
}

async function renderSyncView() {
	const statusCard = document.getElementById('sync-status-card');
	const userList = document.getElementById('sync-user-list');
	const connInfo = document.getElementById('sync-connection-info');
	if (!statusCard || !userList || !connInfo) return;

	let cfg = {};
	try {
		cfg = await (await fetch('./config.json')).json();
	} catch (e) {
		console.error('config load failed:', e);
	}
	const connected = !!(cfg.notionID && cfg.notionAPI);
	const deptLabel = users && users[0] && users[0].department;
	// Notion의 last_edited_time을 우선 소스로 쓰고, 이 서버를 통한 업로드 기록
	// (sync-meta, master만 존재)은 둘 다 있을 때 더 최신 쪽을 고르는 보조 수단으로 쓴다.
	const [syncMeta, notionStatus] = await Promise.all([fetchSyncMeta(), fetchNotionStatus()]);
	function resolveLastUpload(userId) {
		const fromNotion = notionStatus[userId] ? new Date(notionStatus[userId]) : null;
		const fromLocal = syncMeta[userId] ? new Date(syncMeta[userId]) : null;
		if (fromNotion && fromLocal) return fromNotion > fromLocal ? fromNotion : fromLocal;
		return fromNotion || fromLocal;
	}
	const masterLastUpload = resolveLastUpload(masterId);

	statusCard.classList.toggle('disconnected', !connected);
	statusCard.innerHTML = `
		<div class="sync-status-icon"><i></i></div>
		<div class="sync-status-info">
			<div class="sync-status-title">${connected ? '연결됨' + (deptLabel ? ' · ' + deptLabel + ' 업무 데이터베이스' : '') : '연결 안됨'}</div>
			<div class="sync-status-sub">${masterLastUpload ? '마지막 업로드 · ' + timeAgo(masterLastUpload) : '업로드 기록이 없습니다'}</div>
		</div>
		<button type="button" class="sync-status-action" id="sync-now-button" ${connected ? '' : 'disabled'}>새로고침</button>
	`;
	const syncBtn = document.getElementById('sync-now-button');
	if (syncBtn) {
		syncBtn.addEventListener('click', async () => {
			// Notion으로 업로드(push)하지 않는다 — 팀원별 현황을 다시 불러오기만 한다.
			// 업로드는 topbar의 "Upload JSON" 버튼으로만 한다.
			await loadAllUsersTodos(true);
			renderSyncView();
		});
	}

	const map = await loadAllUsersTodos();
	userList.innerHTML = '';
	(users || []).filter((u) => u.active).forEach((u) => {
		const list = map[u.id] || [];
		const lastUpload = resolveLastUpload(u.id);
		const row = document.createElement('div');
		row.className = 'sync-user-row';
		row.innerHTML = `
			<div class="member-avatar" style="background:${memberColor(u)}">${u.name.charAt(0)}</div>
			<div class="sync-user-name">${u.name}</div>
			<div class="sync-user-time">${lastUpload ? '마지막 업로드 · ' + timeAgo(lastUpload) : '업로드 기록 없음'}</div>
			<div class="sync-user-count">${list.length}건</div>
		`;
		userList.appendChild(row);
	});

	function mask(v) {
		if (!v) return '미설정';
		return v.length > 4 ? '••••' + v.slice(-4) : '••••';
	}
	connInfo.innerHTML = `
		<div class="conn-row"><span>Database ID</span><span>${mask(cfg.notionID)}</span></div>
		<div class="conn-row"><span>API Key</span><span>${mask(cfg.notionAPI)}</span></div>
		<div class="conn-note">연결 정보 변경은 config.json 에서 할 수 있습니다.</div>
	`;
}

/* ---------------------- Reports 뷰 ---------------------- */
let reportMemberMonthOffset = 0; // 0=이번 달, 음수=이전 달들
let reportMemberMMMap = null; // 이전/다음 버튼 클릭 시 재조회 없이 다시 그리기 위한 캐시

async function renderReportsView() {
	const countChartEl = document.getElementById('report-count-chart');
	const mmTrendEl = document.getElementById('report-mm-trend');
	const keywordsEl = document.getElementById('report-keywords');
	const memberMMEl = document.getElementById('report-member-mm');
	if (!countChartEl || !mmTrendEl || !keywordsEl || !memberMMEl) return;

	const map = await loadAllUsersTodos();
	const allTodos = Object.values(map).flat();

	// 월별 집계
	const byMonth = {};
	allTodos.forEach((t) => {
		const key = monthKeyOf(t.date);
		if (!key) return;
		if (!byMonth[key]) byMonth[key] = { count: 0, mm: 0 };
		byMonth[key].count += 1;
		byMonth[key].mm += parseFloat(t.month) || 0;
	});
	// "데이터가 있는 달 중 정렬 후 마지막 6개"로 뽑으면, todo에 미래 날짜(예정 업무)가
	// 섞여 있을 때 오늘과 무관하게 가장 미래 쪽 6개 달이 뽑혀서 듬성듬성하고 뒤죽박죽인
	// 것처럼 보이는 문제가 있었다 (예: 26.12, 27.01, 27.05, 27.10, 28.01 …).
	// "최근 6개월"은 오늘 날짜 기준으로 항상 고정된 달(이번 달 포함 과거 5개월)이어야
	// 하므로, 데이터 유무와 상관없이 달 목록을 직접 계산한다.
	const months = getLastNMonthKeys(6);
	const totalCount = months.reduce((sum, m) => sum + (byMonth[m]?.count || 0), 0);

	if (totalCount === 0) {
		countChartEl.innerHTML = '<p class="muted-note">데이터가 없습니다.</p>';
		mmTrendEl.innerHTML = '<p class="muted-note">데이터가 없습니다.</p>';
	} else {
		countChartEl.innerHTML = '';
		const maxCount = Math.max(1, ...months.map((m) => byMonth[m]?.count || 0));
		months.forEach((m) => {
			const count = byMonth[m]?.count || 0;
			const col = document.createElement('div');
			col.className = 'bar-col' + (count === maxCount && count > 0 ? ' bar-max' : '');
			const heightPx = count === 0 ? 0 : Math.max(6, Math.round((count / maxCount) * 100));
			col.innerHTML = `<div class="bar" style="height:${heightPx}px" title="${count}건"></div><div class="bar-label">${formatMonthLabel(m)}</div>`;
			countChartEl.appendChild(col);
		});

		// 위 막대그래프와 같은 시간순(과거 → 최근)으로 정렬해서 두 패널의 순서가 다르게
		// 보이지 않도록 한다 (기존엔 여기만 reverse()로 최근순이라 서로 뒤죽박죽으로 보였음).
		mmTrendEl.innerHTML = '';
		const maxMM = Math.max(0.01, ...months.map((m) => byMonth[m]?.mm || 0));
		months.forEach((m) => {
			const mm = byMonth[m]?.mm || 0;
			const pct = mm === 0 ? 0 : Math.max(2, Math.round((mm / maxMM) * 100));
			const row = document.createElement('div');
			row.className = 'hbar-row';
			row.innerHTML = `<div class="hbar-label">${formatMonthLabel(m)}</div><div class="hbar-track"><div class="hbar-fill" style="width:${pct}%"></div></div><div class="hbar-value">${mm.toFixed(2)}</div>`;
			mmTrendEl.appendChild(row);
		});
	}

	// 키워드 분포 (전체 팀)
	const keywordCounts = {};
	allTodos.forEach((t) => {
		extractKeywords(t.title).forEach((k) => {
			keywordCounts[k] = (keywordCounts[k] || 0) + 1;
		});
	});
	const sortedKeywords = Object.entries(keywordCounts).sort((a, b) => b[1] - a[1]).slice(0, 12);
	keywordsEl.innerHTML = sortedKeywords.length
		? sortedKeywords.map(([k, c], i) => `<span class="chip${i === 0 ? ' chip-top' : ''}">${k} · ${c}</span>`).join('')
		: '<p class="muted-note">키워드가 없습니다.</p>';

	// 팀원별 M/M: 이전/다음 달 버튼으로 다른 달도 확인할 수 있게 offset 기반으로 그린다.
	reportMemberMMMap = map;
	reportMemberMonthOffset = 0;
	initReportMemberMonthNav();
	renderReportMemberMM();
}

function initReportMemberMonthNav() {
	const prevBtn = document.getElementById('report-member-mm-prev');
	const nextBtn = document.getElementById('report-member-mm-next');
	if (!prevBtn || !nextBtn || prevBtn.dataset.bound) return;
	prevBtn.dataset.bound = '1';
	nextBtn.dataset.bound = '1';
	prevBtn.addEventListener('click', () => {
		reportMemberMonthOffset -= 1;
		renderReportMemberMM();
	});
	nextBtn.addEventListener('click', () => {
		if (reportMemberMonthOffset >= 0) return;
		reportMemberMonthOffset += 1;
		renderReportMemberMM();
	});
}

function renderReportMemberMM() {
	const memberMMEl = document.getElementById('report-member-mm');
	const labelEl = document.getElementById('report-member-mm-label');
	const nextBtn = document.getElementById('report-member-mm-next');
	if (!memberMMEl || !reportMemberMMMap) return;

	const monthKey = monthKeyFromOffset(reportMemberMonthOffset);
	if (labelEl) labelEl.textContent = reportMemberMonthOffset === 0 ? '이번 달' : formatMonthLabel(monthKey);
	if (nextBtn) nextBtn.disabled = reportMemberMonthOffset >= 0;

	const perUser = (users || []).filter((u) => u.active).map((u) => ({
		user: u,
		mm: sumMonthValue(reportMemberMMMap[u.id] || [], monthKey),
	})).sort((a, b) => b.mm - a.mm);
	const maxUserMM = Math.max(0.01, ...perUser.map((p) => p.mm));
	memberMMEl.innerHTML = perUser.length
		? perUser.map(({ user, mm }) => `
			<div class="hbar-row">
				<div class="hbar-label">${user.name}</div>
				<div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(2, Math.round((mm / maxUserMM) * 100))}%"></div></div>
				<div class="hbar-value">${mm.toFixed(2)}</div>
			</div>
		`).join('')
		: '<p class="muted-note">데이터가 없습니다.</p>';
}

/* =========================================================================
   휴가일(REST) 뷰
   Notion의 각 유저 페이지에 'rest'라는 text 속성으로 다음 구조를 저장한다:
   [{ "2026": { total, start, last?, end?, day: ["6-16", ...], ban: [...] }, "2025": {...} }]
   - total: 그 해의 총 휴가일 수
   - start: 그 해 연차가 시작되는 월(1~12). 12개월 주기가 이 달부터 시작한다.
   - last: 'last-year' 문자열이면 그래프에서 이 항목을 한 해 앞(왼쪽)으로 밀어서 표시
   - day: 휴가 사용일("월-일"), ban: 반차 사용일. day와 ban에 같은 날짜가 있으면
     그 날은 반차(0.5일)를 썼다는 의미(사용일수 = day.length - ban.length*0.5)
   ========================================================================= */

let restAllUsers = null; // { [userId]: rest 배열 } 캐시
let restLoadedOnce = false;
let restMine = null; // 로그인(=master) 유저의 정규화된 rest 배열
let restSelectedYearKey = null;
let restCalendarCursor = null; // { year, month } - 달력에 현재 보여줄 달
let restSaveTimer = null;

async function fetchRestAll(force) {
	if (restAllUsers && restLoadedOnce && !force) return restAllUsers;
	try {
		const res = await fetch('/rest-all');
		restAllUsers = res.ok ? await res.json() : {};
	} catch (e) {
		console.error('rest-all load failed:', e);
		restAllUsers = {};
	}
	restLoadedOnce = true;
	return restAllUsers;
}

// Notion에는 배열 안에 객체 하나([{ "2026": {...}, ... }])로 저장돼 있어야 하지만,
// 사람이 Notion에서 직접 입력하다 보면 바깥 배열([ ])을 빼먹고 객체({ })만
// 저장하는 경우도 있어서 그 형태도 같이 받아준다.
function normalizeRestArray(rest) {
	if (Array.isArray(rest) && rest.length > 0 && rest[0] && typeof rest[0] === 'object') return rest;
	if (rest && typeof rest === 'object' && !Array.isArray(rest)) return [rest];
	return [{}];
}

function restYearKeys(rest) {
	const obj = normalizeRestArray(rest)[0] || {};
	return Object.keys(obj).map(Number).filter((n) => !Number.isNaN(n)).sort((a, b) => b - a);
}

function formatRestNumber(n) {
	return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

// "월-일" 문자열은 기존 데이터에 "6-16"처럼 패딩 없는 것과 "01-23"처럼 0패딩된 것이
// 섞여 있어서, 비교할 때는 항상 숫자로 변환해서 맞춰본다.
function restKeyMatches(str, month, day) {
	const parts = String(str).split('-').map(Number);
	return parts[0] === month && parts[1] === day;
}
function restArrHas(arr, month, day) {
	return (arr || []).some((s) => restKeyMatches(s, month, day));
}
function restArrRemove(arr, month, day) {
	return (arr || []).filter((s) => !restKeyMatches(s, month, day));
}
function restDateKey(month, day) {
	return `${month}-${day}`;
}

// 시작월 기준으로 12개월 주기를 이루는 (월, 그 해로부터의 연도 오프셋) 목록을 만든다.
// 예: start=6 → 6,7,...,12(오프셋 0) 다음 1,2,...,5(오프셋 1)
function restCycleMonths(startMonth) {
	const months = [];
	for (let m = startMonth; m <= 12; m++) months.push({ month: m, yearOffset: 0 });
	for (let m = 1; m < startMonth; m++) months.push({ month: m, yearOffset: 1 });
	return months;
}

function daysInMonth(year, month) {
	return new Date(year, month, 0).getDate();
}

function currentRestEntry() {
	if (!restMine || restSelectedYearKey == null) return null;
	return restMine[0][restSelectedYearKey] || null;
}

async function renderRestView() {
	const allUsers = await fetchRestAll();
	restMine = normalizeRestArray(allUsers[masterId] || []);
	allUsers[masterId] = restMine; // 최초 로드 시 캐시와 연결(이후 저장 때 참조 공유)
	restAllUsers = allUsers;

	initRestYearSelect();
	renderRestCalendar();
	renderRestSummary();
	renderRestChart(restAllUsers);
}

function initRestYearSelect() {
	const select = document.getElementById('rest-year-select');
	const addBtn = document.getElementById('rest-add-year-btn');
	if (!select) return;
	if (!select.dataset.bound) {
		select.dataset.bound = '1';
		select.addEventListener('change', onRestYearChange);
	}
	// "+ 새 연차 등록"은 select의 옵션이 아니라 별도 버튼이다. 옵션으로 두면 등록된
	// 연도가 하나도 없을 때 그 옵션 하나만 있고 이미 선택된 상태라, 다시 클릭해도
	// (값이 실제로 바뀌지 않아) change 이벤트가 아예 발생하지 않아 동작하지 않았다.
	if (addBtn && !addBtn.dataset.bound) {
		addBtn.dataset.bound = '1';
		addBtn.addEventListener('click', addNewRestYear);
	}
	const keys = restYearKeys(restMine);
	select.innerHTML = keys.map((k) => `<option value="${k}">${k}년</option>`).join('');
	if (restSelectedYearKey == null || !keys.includes(restSelectedYearKey)) {
		restSelectedYearKey = keys.length ? keys[0] : null;
	}
	if (restSelectedYearKey != null) select.value = String(restSelectedYearKey);
}

function onRestYearChange(e) {
	restSelectedYearKey = Number(e.target.value);
	restCalendarCursor = null;
	renderRestCalendar();
	renderRestSummary();
}

function addNewRestYear() {
	const yearStr = prompt('새로 등록할 연도(예: 2027)를 입력하세요.');
	if (!yearStr) {
		return;
	}
	const year = parseInt(yearStr, 10);
	if (!Number.isInteger(year)) {
		alert('연도는 숫자로 입력해 주세요.');
		initRestYearSelect();
		return;
	}
	if (restMine[0][year]) {
		alert('이미 등록된 연도입니다.');
		restSelectedYearKey = year;
		initRestYearSelect();
		renderRestCalendar();
		renderRestSummary();
		return;
	}

	const totalStr = prompt('총 연차 일수를 입력하세요.', '15');
	const total = parseFloat(totalStr);
	if (totalStr === null || Number.isNaN(total)) {
		alert('총 연차 일수를 숫자로 입력해 주세요.');
		initRestYearSelect();
		return;
	}

	const startStr = prompt('연차 시작 월(1~12)을 입력하세요.', '1');
	const start = parseInt(startStr, 10);
	if (!Number.isInteger(start) || start < 1 || start > 12) {
		alert('시작 월은 1~12 사이 숫자로 입력해 주세요.');
		initRestYearSelect();
		return;
	}

	restMine[0][year] = { total, start, day: [], ban: [] };
	restSelectedYearKey = year;
	restCalendarCursor = null;
	initRestYearSelect();
	renderRestCalendar();
	renderRestSummary();
	scheduleSaveRestMine();
}

function renderRestCalendar() {
	const wrap = document.getElementById('rest-calendar');
	if (!wrap) return;
	const entry = currentRestEntry();
	if (!entry) {
		wrap.innerHTML = '<p class="muted-note">등록된 연차가 없습니다. 위에서 "+ 새 연차 등록"을 선택해 주세요.</p>';
		return;
	}
	if (!Array.isArray(entry.day)) entry.day = [];
	if (!Array.isArray(entry.ban)) entry.ban = [];

	const cycle = restCycleMonths(entry.start || 1);
	const baseYear = restSelectedYearKey;

	const cursorIdx0 = restCalendarCursor
		? cycle.findIndex((c) => baseYear + c.yearOffset === restCalendarCursor.year && c.month === restCalendarCursor.month)
		: -1;
	if (cursorIdx0 === -1) {
		const today = new Date();
		const todayIdx = cycle.findIndex((c) => baseYear + c.yearOffset === today.getFullYear() && c.month === today.getMonth() + 1);
		const idx = todayIdx > -1 ? todayIdx : 0;
		restCalendarCursor = { year: baseYear + cycle[idx].yearOffset, month: cycle[idx].month };
	}
	const cursorIdx = cycle.findIndex((c) => baseYear + c.yearOffset === restCalendarCursor.year && c.month === restCalendarCursor.month);

	const dow = ['일', '월', '화', '수', '목', '금', '토'];
	const y = restCalendarCursor.year;
	const m = restCalendarCursor.month;
	const firstWeekday = new Date(y, m - 1, 1).getDay();
	const totalDays = daysInMonth(y, m);
	const today = new Date();

	let cells = '';
	for (let i = 0; i < firstWeekday; i++) cells += '<div class="rest-day-cell out-of-range"></div>';
	for (let d = 1; d <= totalDays; d++) {
		const isDay = restArrHas(entry.day, m, d);
		const isBan = restArrHas(entry.ban, m, d);
		const isToday = y === today.getFullYear() && m === today.getMonth() + 1 && d === today.getDate();
		const cls = ['rest-day-cell'];
		if (isDay && isBan) cls.push('is-half');
		else if (isDay) cls.push('is-day');
		if (isToday) cls.push('is-today');
		cells += `<div class="${cls.join(' ')}" onclick="toggleRestDay(${m}, ${d})">${d}</div>`;
	}

	wrap.innerHTML = `
		<div class="rest-calendar-nav">
			<button type="button" ${cursorIdx <= 0 ? 'disabled' : ''} onclick="moveRestMonth(-1)">‹</button>
			<div class="rest-calendar-label">${y}년 ${m}월</div>
			<button type="button" ${cursorIdx >= cycle.length - 1 ? 'disabled' : ''} onclick="moveRestMonth(1)">›</button>
		</div>
		<div class="rest-calendar-grid">
			${dow.map((d) => `<div class="dow">${d}</div>`).join('')}
			${cells}
		</div>
	`;
}

function moveRestMonth(delta) {
	const entry = currentRestEntry();
	if (!entry || !restCalendarCursor) return;
	const cycle = restCycleMonths(entry.start || 1);
	const baseYear = restSelectedYearKey;
	const idx = cycle.findIndex((c) => baseYear + c.yearOffset === restCalendarCursor.year && c.month === restCalendarCursor.month);
	const nextIdx = idx + delta;
	if (nextIdx < 0 || nextIdx >= cycle.length) return;
	restCalendarCursor = { year: baseYear + cycle[nextIdx].yearOffset, month: cycle[nextIdx].month };
	renderRestCalendar();
}

// 클릭할 때마다 "미사용 → 연차 → 반차 → 미사용" 순서로 순환한다.
function toggleRestDay(month, day) {
	const entry = currentRestEntry();
	if (!entry) return;
	if (!Array.isArray(entry.day)) entry.day = [];
	if (!Array.isArray(entry.ban)) entry.ban = [];

	const inDay = restArrHas(entry.day, month, day);
	const inBan = restArrHas(entry.ban, month, day);

	if (!inDay) {
		entry.day.push(restDateKey(month, day));
	} else if (!inBan) {
		entry.ban.push(restDateKey(month, day));
	} else {
		entry.day = restArrRemove(entry.day, month, day);
		entry.ban = restArrRemove(entry.ban, month, day);
	}

	renderRestCalendar();
	renderRestSummary();
	scheduleSaveRestMine();
}

function renderRestSummary() {
	const wrap = document.getElementById('rest-summary');
	if (!wrap) return;
	const entry = currentRestEntry();
	if (!entry) {
		wrap.innerHTML = '';
		return;
	}
	const dayLen = (entry.day || []).length;
	const banLen = (entry.ban || []).length;
	const used = dayLen - banLen * 0.5;
	const total = entry.total || 0;
	wrap.innerHTML = `
		<div>총 <strong>${formatRestNumber(total)}</strong>일</div>
		<div>사용 <strong>${formatRestNumber(used)}</strong>일</div>
		<div>잔여 <strong>${formatRestNumber(total - used)}</strong>일</div>
	`;
}

function scheduleSaveRestMine() {
	clearTimeout(restSaveTimer);
	restSaveTimer = setTimeout(saveRestMine, 600);
}

async function saveRestMine() {
	if (!masterId || !restMine) return;
	try {
		await fetch(`/rest/${encodeURIComponent(masterId)}`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ rest: restMine }),
		});
		if (restAllUsers) {
			restAllUsers[masterId] = restMine;
			renderRestChart(restAllUsers);
		}
	} catch (e) {
		console.error('rest 저장 실패:', e);
	}
}

// 하단 "전체 휴가 사용 현황": 연도별로 묶어서 팀원별 바 차트를 그린다.
function renderRestChart(allUsers) {
	const wrap = document.getElementById('rest-chart-wrap');
	if (!wrap || !allUsers) return;

	const activeUsers = (users || []).filter((u) => u.active);
	const yearKeySet = new Set();
	activeUsers.forEach((u) => {
		restYearKeys(allUsers[u.id] || []).forEach((k) => yearKeySet.add(k));
	});
	const sortedYears = [...yearKeySet].sort((a, b) => b - a);

	if (sortedYears.length === 0) {
		wrap.innerHTML = '<p class="muted-note">등록된 휴가 데이터가 없습니다.</p>';
		return;
	}

	const unit = 28; // 1개월당 px
	wrap.innerHTML = sortedYears.map((yearKey) => {
		const rows = activeUsers.map((u) => {
			const restArr = normalizeRestArray(allUsers[u.id] || []);
			const entry = restArr[0][yearKey];
			return entry ? renderRestPersonRow(u, entry, yearKey, unit) : '';
		}).join('');

		return `
			<div class="rest-year-section">
				<p class="year">${yearKey} 휴가사용일</p>
				<div class="rest-timeline">${rows || '<p class="muted-note">이 연도에 등록된 팀원이 없습니다.</p>'}</div>
			</div>
		`;
	}).join('');
}

function renderRestPersonRow(user, entry, yearKey, unit) {
	const total = entry.total || 0;
	const start = entry.start || 1;
	const end = entry.end;
	const dayArr = entry.day || [];
	const banArr = entry.ban || [];
	const useLength = dayArr.length - banArr.length * 0.5;
	const percent = total > 0 ? Math.min(100, (useLength / total) * 100) : 0;

	const isLast = entry.last === 'last-year';
	const labelYear = isLast ? yearKey - 1 : yearKey;

	// 레인은 [지난해 구간(0~12unit) | 이 연도 구간(12~24unit)] 두 구간으로 이뤄지고,
	// 기본 바는 "이 연도" 구간에서 시작월(start)에 따라 좌우로 위치가 달라지며,
	// last-year 항목만 CSS transform으로 지난해 구간까지 통째로 왼쪽으로 밀려 보인다.
	const laneOffset = unit * 12;
	let barWidth = 12 * unit;
	if (end) {
		barWidth = (end > start ? (end - start) : (12 + end - start)) * unit;
	}
	const moveLeft = laneOffset + unit * (start - 1);

	let endMonthLabel = start - 1 === 0 ? `${labelYear}-12월 까지` : `${labelYear + 1}-${start - 1}월 까지`;
	if (end) endMonthLabel = `${labelYear}-${end}월 까지`;

	const finished = percent >= 100;
	const rowId = `rest-detail-${user.id}-${yearKey}`;

	return `
		<div class="rest-person">
			<div class="rest-person-row">
				<p class="name"><strong>${user.name}</strong> : <span class="rest-used-highlight">${formatRestNumber(useLength)} 사용</span> (총 ${formatRestNumber(total)}일, 시작월: ${start}월)</p>
				<div class="rest-track">
					<div class="rest-track-lane">
						<div class="rest-bar${finished ? ' finished' : ''}${isLast ? ' rest-bar-last' : ''}" style="width:${barWidth}px; left:${moveLeft}px; --transLeft:-${laneOffset}px;">
							<span class="rest-bar-fill" style="width:${percent}%" onclick="toggleRestDetail('${rowId}')">▾</span>
						</div>
					</div>
					<div class="rest-bar-end-label">${endMonthLabel}</div>
				</div>
			</div>
			<div class="rest-detail" id="${rowId}">
				<p>사용일: ${dayArr.join(', ') || '-'}</p>
				<p>반차: ${banArr.join(', ') || '-'}</p>
			</div>
		</div>
	`;
}

function toggleRestDetail(id) {
	const el = document.getElementById(id);
	if (el) el.classList.toggle('open');
}

/* ---------------------- 설정: 표시 행수 세그먼트 컨트롤 ---------------------- */
function initLimitSegmented() {
	const wrap = document.getElementById('limit-segmented');
	if (!wrap) return;
	const syncActive = () => {
		const current = limit === Infinity ? 'all' : String(limit);
		wrap.querySelectorAll('button').forEach((b) => {
			b.classList.toggle('active', b.dataset.limit === current);
		});
	};
	syncActive();
	wrap.addEventListener('click', async (e) => {
		const btn = e.target.closest('button[data-limit]');
		if (!btn) return;
		const raw = btn.dataset.limit;
		const value = raw === 'all' ? 'all' : parseInt(raw, 10);
		try {
			await fetch('/config/limit', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ limit: value }),
			});
		} catch (err) {
			console.error('limit update failed:', err);
		}
		limit = value === 'all' ? Infinity : value;
		syncActive();
		renderTodos(todos.slice(0, limit));
	});
}

/* ---------------------- 설정: 테마 그리드 (5개 큐레이션 옵션) ---------------------- */
const CURATED_THEMES = [
	{ file: '', label: 'Light · 기본', swatch: '#ffffff', swatchBorder: '#d7dbe3' },
	{ file: 'dark.css', label: 'Dark', swatch: '#20242c' },
	{ file: 'mono.css', label: 'Mono', swatch: '#e4e4e4', swatchBorder: '#cfcfcf' },
	{ file: 'note.css', label: 'Note', swatch: '#fbf5e9', swatchBorder: '#ecdfc4' },
	{ file: 'notion.css', label: 'Notion', swatch: '#2f2f2f' },
];

function initThemeGrid() {
	const grid = document.getElementById('theme-grid');
	if (!grid || grid.dataset.bound) {
		if (grid) renderThemeGridOptions(grid);
		return;
	}
	grid.dataset.bound = '1';
	renderThemeGridOptions(grid);
	grid.addEventListener('click', (e) => {
		const btn = e.target.closest('.theme-option');
		if (!btn || !themeSelect) return;
		const file = btn.dataset.theme;
		if (themeSelect.value === file) return;
		themeSelect.value = file;
		themeSelect.dispatchEvent(new Event('change'));
	});
}

function renderThemeGridOptions(grid) {
	const current = themeSelect ? themeSelect.value : '';
	grid.innerHTML = CURATED_THEMES.map((t) => `
		<button type="button" class="theme-option${t.file === current ? ' active' : ''}" data-theme="${t.file}">
			<span class="theme-swatch" style="background:${t.swatch};${t.swatchBorder ? 'border-color:' + t.swatchBorder : ''}"></span>
			<span class="theme-option-label">${t.label}</span>
		</button>
	`).join('');
}

/* =========================================================================
   내장 기능 (구 plugins): 예전엔 config.json의 plugins 배열로 매 렌더마다
   ui.js / month.js / time-alert.js를 <script> 태그로 다시 불러왔다.
   (반복 로드 시 top-level let 재선언 오류가 나는 등 불안정해서) 이제는
   항상 켜져 있는 내장 기능으로 병합한다. reload-everyday.js는 제거했다.
   ========================================================================= */

// ---- ui.js 병합: 키워드 태그 / 날짜 색상 / 주 구분선 / 상세보기 모달 ----

/* =========================================================================
   업무 순서/날짜 드래그 변경. .drag-handle(날짜 왼쪽, 예전 .fn-update 자리)로만
   드래그를 시작할 수 있고, 놓은 위치의 이웃 업무 날짜를 그대로 물려받는다.
   목록은 항상 날짜 내림차순으로 재정렬되므로(Array.sort는 안정 정렬이라 같은
   날짜끼리는 배열 순서가 유지됨), 드래그로 배열 순서 + 날짜를 함께 맞춰주면
   재정렬 뒤에도 놓은 자리 그대로 보인다.
   ========================================================================= */
let dragSourceId = null;

function clearDragOverMarkers() {
	document.querySelectorAll('#todo-list .li.drag-over-before, #todo-list .li.drag-over-after').forEach((el) => {
		el.classList.remove('drag-over-before', 'drag-over-after');
	});
}

todoList.addEventListener('dragstart', (e) => {
	const handle = e.target.closest('.drag-handle');
	const li = handle && handle.closest('.li');
	if (!li) {
		e.preventDefault();
		return;
	}
	dragSourceId = li.id;
	e.dataTransfer.effectAllowed = 'move';
	e.dataTransfer.setData('text/plain', li.id);
	// 핸들만 잡았어도 행 전체가 따라다니는 것처럼 보이도록 드래그 이미지를 li로 지정
	const rect = li.getBoundingClientRect();
	e.dataTransfer.setDragImage(li, e.clientX - rect.left, e.clientY - rect.top);
	li.classList.add('dragging');
});

todoList.addEventListener('dragover', (e) => {
	if (!dragSourceId) return;
	const targetLi = e.target.closest('.li');
	if (!targetLi || targetLi.id === dragSourceId) return;
	e.preventDefault();
	e.dataTransfer.dropEffect = 'move';

	const rect = targetLi.getBoundingClientRect();
	const isAfter = e.clientY - rect.top > rect.height / 2;
	clearDragOverMarkers();
	targetLi.classList.add(isAfter ? 'drag-over-after' : 'drag-over-before');
});

todoList.addEventListener('drop', (e) => {
	if (!dragSourceId) return;
	e.preventDefault();
	clearDragOverMarkers();

	const targetLi = e.target.closest('.li');
	const srcId = dragSourceId;
	dragSourceId = null;
	if (!targetLi || targetLi.id === srcId) return;

	const sourceIndex = todos.findIndex((t) => t.id === srcId);
	let targetIndex = todos.findIndex((t) => t.id === targetLi.id);
	if (sourceIndex === -1 || targetIndex === -1) return;

	const rect = targetLi.getBoundingClientRect();
	const isAfter = e.clientY - rect.top > rect.height / 2;
	const targetDate = todos[targetIndex].date;

	const [dragged] = todos.splice(sourceIndex, 1);
	if (sourceIndex < targetIndex) targetIndex -= 1;
	const insertAt = isAfter ? targetIndex + 1 : targetIndex;
	dragged.date = targetDate;
	todos.splice(insertAt, 0, dragged);

	countingTodo(todos);
	saveTodos();
	syncMasterAggregate();
	if (typeof mMonthInit !== 'undefined') {
		mMonthInit(todos);
	}
	renderTodos(todos);
});

todoList.addEventListener('dragend', () => {
	dragSourceId = null;
	document.querySelectorAll('#todo-list .li.dragging').forEach((el) => el.classList.remove('dragging'));
	clearDragOverMarkers();
});

function dateColorize() {
	let dateArr = []; // [-3day, -2day, yesterday, today, tomorrow, +2day, +3day]
	const dateCalc = 86400000;
	let dateSets_i = -3;
	while (dateSets_i < 4) {
		var yyyy, dd, mm;
		var dateTemp = new Date(new Date().getTime() + dateCalc * dateSets_i);
		yyyy = dateTemp.getFullYear();
		mm = dateTemp.getMonth() + 1;
		dd = dateTemp.getDate();
		mm < 10 ? (mm = '0' + mm) : (mm = mm);
		dd < 10 ? (dd = '0' + dd) : (dd = dd);
		dateArr.push(yyyy + '-' + mm + '-' + dd);
		dateSets_i++;
	}

	document.querySelectorAll('#todo-list .li').forEach((that) => {
		var date = that.querySelector('.date');
		var k = 0;
		while (k < dateArr.length) {
			if (date.innerHTML === dateArr[k]) {
				that.classList.add('day-in' + (k - 3));
				break;
			}
			k++;
		}
	});
}

function keywordInit() {
	const lists = document.querySelectorAll('#todo-list .li');
	let keywords = [];
	lists.forEach((that) => {
		let title = that.querySelector('span.title');
		if (title.innerHTML.indexOf('[') > -1 && title.innerHTML.indexOf(']') > -1) {
			var keywordOrigin = title.innerHTML.match(/\[.*\]/gi);
			keywordOrigin += '';
			var keyword = keywordOrigin.split('[').join('');
			keyword = keyword.split(']').join('');
			if (keyword.indexOf(',') > -1) {
				keyword = keyword.replace(/\s/g, '');
				var keys = keyword.split(',');
				keywords = keywords.concat(keys);
				keywords = keywords.filter((item, pos) => keywords.indexOf(item) === pos);
			} else if (keywords.indexOf(keyword) === -1) {
				keywords.push(keyword);
			}
			for (var n = 0; n < keywords.length; n++) {
				if (keywordOrigin.indexOf(keywords[n]) > -1) {
					that.classList.add('key-' + n);
				}
			}
		}
	});

	const keyWrap = document.getElementById('keywords');
	if (keyWrap) {
		keyWrap.innerHTML = '';
	}
	for (var j = 0; j < keywords.length; j++) {
		const keys = document.getElementById('keywords');
		const tag = '<a href="javascript:void(0)" class="keyword" key_value="key-' + j + '">' + keywords[j] + '</a>';
		keys.insertAdjacentHTML('beforeend', tag);
	}

	document.querySelectorAll(`a[key_value*="key-"]`).forEach((i) => {
		i.addEventListener('click', function () {
			const keyclass = this.getAttribute('key_value');
			const tagLi = document.querySelectorAll('.li.' + keyclass);
			if (this.classList.contains('active')) {
				this.classList.remove('active');
				tagLi.forEach((item) => item.classList.remove('list-checked'));
			} else {
				this.classList.add('active');
				tagLi.forEach((item) => item.classList.add('list-checked'));
			}
			return false;
		});
	});
}

function deployView(obj) {
	const li = obj.closest('.li');
	var thisID = li.getAttribute('id');

	var cont, commit;
	tabTodos.map(function (a) {
		if (a.id == thisID) {
			cont = a.detail;
			commit = a.commit;
		}
	});
	displayCurrent(thisID);
	toLayer(cont, commit);
}

function displayCurrent(id) {
	document.querySelectorAll('.li').forEach((li) => li.classList.remove('current'));
	document.querySelector('#' + id).classList.add('current');
}

function toLayer(cont, cmmt) {
	const content = cont ? cont.replace(/\n/g, '<br>') : '';
	const commit = cmmt ? cmmt : '';
	const button = cmmt ? '<button type="button" class="layer-action-btn" onclick="this.previousElementSibling.click(); viewCommitLog();">키워드 복사 + bash 창 열기</button>' : '';
	const layer = `
		<div class="layer">
			<div class="cont">
				<div class="commit">커밋 키워드: <span class="commit-text" onclick="copyString(this)" title="클릭하여 복사: ${commit}">${commit}</span> ${button}</div>
				<div class="str">${content}</div>
			</div>
		</div>
	`;
	document.documentElement.insertAdjacentHTML('beforeend', layer);
	document.querySelector('.layer .cont').addEventListener('click', function (e) {
		e.preventDefault();
	});
}

function layerRemove() {
	const layer = document.querySelector('.layer');
	layer.remove();
	document.querySelectorAll('.li').forEach((li) => li.classList.remove('current'));
}

document.documentElement.addEventListener('click', function (e) {
	const layer = document.querySelector('.layer');
	if (!layer) return;
	if (e.target.classList.contains('layer')) {
		layerRemove();
	}
});

function markWeekStart() {
	const items = Array.from(document.querySelectorAll('#todo-list .li'));
	const dateItems = items.map((item) => {
		const dateStr = item.querySelector('.date').textContent.trim();
		return { element: item, date: new Date(dateStr), dateStr };
	});
	const weeks = new Map();
	dateItems.forEach(({ element, date, dateStr }) => {
		const year = date.getFullYear();
		const weekNumber = getWeekNumber(date);
		const key = `${year}-${weekNumber}`;
		if (!weeks.has(key)) weeks.set(key, []);
		weeks.get(key).push({ element, date, dateStr });
	});
	weeks.forEach((weekItems) => {
		let sundayItem = [...weekItems].reverse().find(({ date }) => date.getDay() === 6);
		if (!sundayItem) {
			const earliestDateStr = weekItems[weekItems.length - 1].dateStr;
			sundayItem = [...weekItems].reverse().find(({ dateStr }) => dateStr === earliestDateStr);
		}
		if (sundayItem) {
			const lastMatchingItem = [...weekItems].reverse().find(({ dateStr }) => dateStr === sundayItem.dateStr);
			lastMatchingItem.element.classList.add('week-devide');
		}
	});
}

function getWeekNumber(date) {
	const start = new Date(date.getFullYear(), 0, 1);
	const diff = Math.floor((date - start) / (1000 * 60 * 60 * 24));
	return Math.floor((diff + start.getDay()) / 7);
}

function copyString(element) {
	const textToCopy = element.textContent;
	navigator.clipboard.writeText(textToCopy)
		.then(() => {
			console.log('텍스트가 클립보드에 복사되었습니다.');
			// 복사됐다는 걸 눈으로 바로 알 수 있도록 잠깐 표시를 준다.
			element.classList.add('copied');
			setTimeout(() => element.classList.remove('copied'), 900);
		})
		.catch((err) => console.error('클립보드 복사에 실패했습니다: ', err));
}

async function viewCommitLog() {
	await fetch('/run-commit-log');
}

// ---- month.js 병합: 월별 M/M 합계 사이드바 ----
// #mmCont는 정적 HTML에 항상 존재하므로 동적 생성/스타일 주입 로직은 제거했다.

function filterByMonth(arr) {
	return arr.filter((obj) => obj.hasOwnProperty('month'));
}

function mMonthInit(obj) {
	const mmCont = document.getElementById('mmCont');
	if (!mmCont) return;
	mmCont.innerHTML = '';

	let monthlySums = {};
	filterByMonth(obj).forEach(function (item) {
		var date = new Date(item.date);
		var monthh = date.getFullYear() + '-' + (date.getMonth() + 1).toString().padStart(2, '0');
		if (!monthlySums[monthh]) monthlySums[monthh] = 0;
		var sumVal = parseFloat(item.month);
		if (!isNaN(sumVal)) monthlySums[monthh] += sumVal;
	});

	Object.keys(monthlySums).forEach(function (item) {
		var value = monthlySums[item] === 0 ? 0 : monthlySums[item].toFixed(2);
		var div = `<div class="mm"><span class="date_txt">${item}</span><span class="mm_txt">${value}</span></div>`;
		mmCont.insertAdjacentHTML('beforeend', div);
	});
}

// ---- time-alert.js 병합: 설정 화면 체크박스/시간으로 켜고 끄는 업로드 알림 ----

let uploadAlertTimer = null;
let uploadAlertTime = null;

// 시스템 alert() 대신 #upload-button과 .topbar-right 사이의 zone에 닫을 수 있는
// 배너를 innerHTML로 띄운다. 화면을 막지 않고, 닫기 전까지 그대로 떠 있는다.
function showUploadAlertBanner(message) {
	const zone = document.getElementById('upload-alert-zone');
	if (!zone) return;
	zone.innerHTML = `
		<div class="upload-alert-banner">
			<span class="upload-alert-text">${message}</span>
			<button type="button" class="upload-alert-close" title="닫기" onclick="closeUploadAlertBanner()">×</button>
		</div>
	`;
}

function closeUploadAlertBanner() {
	const zone = document.getElementById('upload-alert-zone');
	if (zone) zone.innerHTML = '';
}

// 1초마다 계속 시각을 검사하던 setInterval을 없애고, 지정 시각까지 남은 시간을
// 계산해 딱 한 번만 울리는 setTimeout으로 바꿨다. 배너를 닫아도 반복해서 다시
// 뜨는 문제가 없다. 오늘 그 시각이 이미 지났으면 아무것도 예약하지 않는다
// (시간을 다시 설정하거나, 다음날 새로 열면 그때 기준으로 다시 예약된다).
function startUploadAlertTimer() {
	stopUploadAlertTimer();
	if (!uploadAlertTime) return;

	const [hour, minute] = uploadAlertTime.split(':').map(Number);
	const now = new Date();
	const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
	const delay = target.getTime() - now.getTime();
	if (delay < 0) return;

	uploadAlertTimer = setTimeout(() => {
		uploadAlertTimer = null;
		showUploadAlertBanner(`지정한 시간 ${uploadAlertTime} 입니다!`);
	}, delay);
}

function stopUploadAlertTimer() {
	if (uploadAlertTimer) {
		clearTimeout(uploadAlertTimer);
		uploadAlertTimer = null;
	}
}

async function initUploadAlert() {
	const checkbox = document.getElementById('alert-enabled-checkbox');
	const timeInput = document.getElementById('alert-time-input');
	if (!checkbox || !timeInput) return;

	let cfg = {};
	try {
		cfg = await (await fetch('./config.json')).json();
	} catch (e) {
		console.error('config load failed:', e);
	}

	uploadAlertTime = cfg.uploadAlertTime || '18:00';
	const enabled = !!cfg.uploadAlertEnabled;
	checkbox.checked = enabled;
	timeInput.value = uploadAlertTime;
	timeInput.disabled = !enabled;
	if (enabled) startUploadAlertTimer();

	async function persistAlertSetting() {
		try {
			await fetch('/config/alert', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ enabled: checkbox.checked, time: timeInput.value }),
			});
		} catch (e) {
			console.error('alert setting update failed:', e);
		}
	}

	checkbox.addEventListener('change', () => {
		timeInput.disabled = !checkbox.checked;
		if (checkbox.checked) {
			if (!timeInput.value) timeInput.value = '18:00';
			uploadAlertTime = timeInput.value;
			startUploadAlertTimer();
		} else {
			stopUploadAlertTimer();
		}
		persistAlertSetting();
	});

	timeInput.addEventListener('change', () => {
		uploadAlertTime = timeInput.value;
		if (checkbox.checked) startUploadAlertTimer();
		persistAlertSetting();
	});
}

// 설정 화면의 "Title(로고) 내용 입력": 입력값을 상단바 로고에 바로 반영하고,
// 타이핑이 잠시 멈추면(디바운스) config.json 에 저장한다.
async function initLogoTextSetting() {
	const input = document.getElementById('logo-text-input');
	if (!input) return;
	const logoEl = document.getElementById('topbar-logo');

	let cfg = {};
	try {
		cfg = await (await fetch('./config.json')).json();
	} catch (e) {
		console.error('config load failed:', e);
	}
	input.value = cfg.logoText || '';

	let saveTimer = null;
	input.addEventListener('input', () => {
		if (logoEl) logoEl.textContent = input.value;
		clearTimeout(saveTimer);
		saveTimer = setTimeout(async () => {
			try {
				await fetch('/config/logo-text', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ text: input.value }),
				});
			} catch (e) {
				console.error('logo text update failed:', e);
			}
		}, 400);
	});
}

document.addEventListener('DOMContentLoaded', () => {
	initViewRouting();
	initUploadAlert();
	initLogoTextSetting();
});
