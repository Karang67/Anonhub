/**
 * @file utils/gracefulShutdown.js
 * @description Idempotent, bounded-timeout graceful shutdown coordinator for AnonHub backend.
 * Order:
 *   1. Stop accepting new activity writes
 *   2. Stop accepting new HTTP connections
 *   3. Flush pending whiteboard activities BEFORE closing MongoDB
 *   4. Close Socket.IO
 *   5. Close MongoDB connection
 *
 * Note: Protects graceful SIGINT/SIGTERM stops only; cannot guarantee durability
 * across hard crashes (SIGKILL) or sudden power loss.
 */

function createGracefulShutdown({
    server,
    io,
    mongoose,
    flushActivities,
    flushCodingDocs,
    beginShutdown,
    onCleanup,
    log = () => {},
    timeoutMs = 10_000,
    onExit = (code) => process.exit(code)
}) {
    let inProgress = false;

    return async function shutdown(signal = 'SIGTERM') {
        if (inProgress) {
            log('warn', `[SHUTDOWN] Ignoring duplicate ${signal} — shutdown already in progress.`);
            return { skipped: true };
        }
        inProgress = true;
        let exitCode = 0;
        let timedOut = false;

        log('info', `[SHUTDOWN] Received ${signal} — starting graceful shutdown.`);

        const timeoutHandle = setTimeout(() => {
            timedOut = true;
            log('error', `[SHUTDOWN] Timed out after ${timeoutMs}ms — forcing exit.`);
            onExit(1);
        }, timeoutMs);
        timeoutHandle.unref?.();

        try {
            // 1. Stop accepting new activity writes & clear ephemeral timers
            if (typeof beginShutdown === 'function') {
                beginShutdown();
            }
            if (typeof onCleanup === 'function') {
                onCleanup();
            }

            // 2. Stop accepting new HTTP connections
            if (server && typeof server.close === 'function') {
                await new Promise((resolve) => {
                    server.close((err) => {
                        if (err) log('warn', `[SHUTDOWN] HTTP server close warning: ${err.message}`);
                        resolve();
                    });
                });
            }

            // 3. Flush pending whiteboard activity buffers & dirty coding Yjs docs BEFORE closing MongoDB
            if (typeof flushCodingDocs === 'function') {
                try {
                    const yjsRes = await flushCodingDocs();
                    if (yjsRes && yjsRes.failed > 0) {
                        log('warn', `[SHUTDOWN] Yjs flush partial: flushed=${yjsRes.flushed}, failed=${yjsRes.failed}, timedOut=${yjsRes.timedOut}`);
                    } else {
                        log('info', `[SHUTDOWN] Dirty coding Yjs docs flushed (count=${yjsRes?.flushed ?? 0}).`);
                    }
                } catch (err) {
                    exitCode = 1;
                    log('error', `[SHUTDOWN] Failed flushing coding Yjs docs: ${err?.message || err}`);
                }
            }
            if (typeof flushActivities === 'function') {
                try {
                    await flushActivities();
                    log('info', '[SHUTDOWN] Pending whiteboard activities flushed.');
                } catch (err) {
                    exitCode = 1;
                    log('error', `[SHUTDOWN] Failed flushing pending activities: ${err?.message || err}`);
                }
            }

            // 4. Close Socket.IO server
            if (io && typeof io.close === 'function') {
                await new Promise((resolve) => {
                    io.close(() => resolve());
                });
            }

            // 5. Close MongoDB connection strictly after flush
            if (mongoose?.connection && mongoose.connection.readyState !== 0) {
                try {
                    await mongoose.connection.close();
                    log('info', '[SHUTDOWN] MongoDB connection closed.');
                } catch (err) {
                    exitCode = 1;
                    log('error', `[SHUTDOWN] MongoDB close error: ${err?.message || err}`);
                }
            }

            clearTimeout(timeoutHandle);
            if (!timedOut) {
                log('info', `[SHUTDOWN] Graceful shutdown complete (exitCode=${exitCode}).`);
                onExit(exitCode);
            }
            return { skipped: false, exitCode };
        } catch (err) {
            clearTimeout(timeoutHandle);
            log('error', `[SHUTDOWN] Unexpected shutdown error: ${err?.message || err}`);
            if (!timedOut) onExit(1);
            return { skipped: false, exitCode: 1 };
        }
    };
}

module.exports = { createGracefulShutdown };
