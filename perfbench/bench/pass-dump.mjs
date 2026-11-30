process.on('exit', () => { console.error(JSON.stringify([...(globalThis.__pass ?? new Map())].sort((a,b)=>b[1]-a[1]))); });
