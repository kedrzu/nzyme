import { spawn } from 'node:child_process';

/**
 * Tries to open the URL in the default browser, detached and without waiting. Never throws: where no
 * browser can open (a server, a container), the caller prints the URL anyway.
 * @param env The environment the browser gets instead of this process's. A browser that was not running yet
 * inherits it for as long as it lives, so a process holding credentials in its environment passes one without them.
 * @util
 */
export function openInBrowser(url: string, env?: NodeJS.ProcessEnv) {
    const [command, args]: [string, string[]] =
        process.platform === 'darwin'
            ? ['open', [url]]
            : process.platform === 'win32'
              ? // Not `cmd /c start`: cmd splits the URL at each `&` and expands `%` and `^`.
                ['rundll32', ['url.dll,FileProtocolHandler', url]]
              : ['xdg-open', [url]];
    try {
        spawn(command, args, { stdio: 'ignore', detached: true, env })
            .on('error', () => {})
            .unref();
    } catch {
        // No browser here: the caller prints the URL anyway.
    }
}
