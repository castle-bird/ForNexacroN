import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { useEditorStore } from '../store';

/** Short notice at the lower right. It stays while the pointer is on it. */
export function Toast() {
	const toast = useEditorStore(state => state.toast);
	const [hover, setHover] = useState(false);
	useEffect(() => {
		if (!toast || hover) {
			return;
		}
		const timer = setTimeout(() => useEditorStore.setState({ toast: undefined }), toast.error ? 8000 : 4000);
		return () => clearTimeout(timer);
	}, [toast, hover]);
	return toast && (
		<div key={toast.key} className={clsx('toast', { 'toast-error': toast.error })} role={toast.error ? 'alert' : 'status'}
			onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
			{toast.message}
		</div>
	);
}
