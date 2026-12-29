const publicEmail = /@(?:users\.noreply\.github\.com|anthropic\.com|(?:[\w-]+\.)*example\.(?:com|org|net))$/i;
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 추가된 줄에서 개인 경로·계정명·이메일·토큰을 찾는다. 값은 출력하지 않고 위치만 알린다. */
export function findSecrets(diff, { user, folder }) {
	const local = folder.split(/[\\/]/).filter(Boolean).map(escape).join('[\\\\/]+');
	const rules = [
		['개인 폴더 경로', /[a-z]:[\\/]+Users[\\/]+(?!Public\b|<|%|\$)\w/i],
		// C:\ 처럼 한 단계뿐인 상위 폴더는 이름만으로 판단할 수 없다
		...folder.split(/[\\/]/).filter(Boolean).length > 1 ? [['이 PC의 작업 폴더', new RegExp(local + '[\\\\/]', 'i')]] : [],
		// 짧거나 흔한 계정명은 일반 낱말과 겹친다
		...user.length > 4 && !/^(?:admin|runner|user)/i.test(user) ? [['이 PC의 계정명', new RegExp('\\b' + escape(user) + '\\b', 'i')]] : [],
		['토큰 또는 비밀 키', /\b(?:gh[pousr]_\w{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16}|sk-[\w-]{30,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
	];
	const found = [];
	let file = '';
	let line = 0;
	for (const text of diff.split('\n')) {
		const hunk = /^@@ .* \+(\d+)/.exec(text);
		if (text.startsWith('+++ ')) {
			file = text.slice(6);
		} else if (hunk) {
			line = Number(hunk[1]);
		} else if (text.startsWith('+')) {
			const names = rules.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
			if ((text.match(/[\w.+-]+@(?:[\w-]+\.)+[a-z]{2,}\b/gi) ?? []).some(email => !publicEmail.test(email)) && file !== 'package-lock.json') {
				names.push('이메일 주소');
			}
			found.push(...names.map(name => `${file}:${line}: ${name}`));
			line++;
		}
	}
	return found;
}
