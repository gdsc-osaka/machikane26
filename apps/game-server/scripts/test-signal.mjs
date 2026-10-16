const baseUrl = process.env.GAME_SERVER_URL ?? "http://127.0.0.1:8787";
const sessionId = process.env.TEST_SESSION_ID ?? `signal-test-${Date.now()}`;
const testSignalToken = process.env.TEST_SIGNAL_TOKEN ?? "local-test-signal";
const arDeviceToken = process.env.AR_DEVICE_TOKEN ?? "local-ar-token";
const hardwareDeviceToken = process.env.HARDWARE_DEVICE_TOKEN ?? "local-hardware-token";
const connectionOnly = process.argv.includes("--connection-only");
const sockets = new Set();

const wsUrl = `${baseUrl.replace(/^http/, "ws")}/ws?sessionId=${encodeURIComponent(sessionId)}`;

function waitForMessage(client, predicate, timeoutMs = 5_000) {
	return new Promise((resolve, reject) => {
		const queued = client.queue.findIndex(predicate);
		if (queued >= 0) {
			resolve(client.queue.splice(queued, 1)[0]);
			return;
		}

		const timeout = setTimeout(() => {
			client.waiters = client.waiters.filter((waiter) => waiter !== waiterEntry);
			reject(new Error(`Timed out waiting for a WebSocket message from ${client.role}.`));
		}, timeoutMs);

		const waiterEntry = (message) => {
			if (!predicate(message)) return false;
			clearTimeout(timeout);
			resolve(message);
			return true;
		};
		client.waiters.push(waiterEntry);
	});
}

async function connectClient(role, clientId, deviceToken, teamId) {
	const socketUrl = teamId === undefined ? wsUrl : `${wsUrl}&teamId=${teamId}`;
	const socket = new WebSocket(socketUrl);
	sockets.add(socket);
	const client = { role, socket, queue: [], waiters: [] };

	socket.addEventListener("message", (event) => {
		const message = JSON.parse(event.data);
		if (process.env.DEBUG_SIGNAL_TEST === "true") console.log(`${role} <- ${message.type}`, message.payload ?? "");
		const waiter = client.waiters.find((candidate) => candidate(message));
		if (waiter !== undefined) {
			client.waiters = client.waiters.filter((candidate) => candidate !== waiter);
		} else {
			client.queue.push(message);
		}
	});

	await new Promise((resolve, reject) => {
		const timeout = setTimeout(() => reject(new Error(`Timed out connecting ${role}.`)), 5_000);
		socket.addEventListener("open", () => {
			clearTimeout(timeout);
			resolve();
		});
		socket.addEventListener("error", () => {
			clearTimeout(timeout);
			reject(new Error(`WebSocket connection failed for ${role}.`));
		});
	});

	socket.send(
		JSON.stringify({
			protocolVersion: "0.1",
			type: "CLIENT_HELLO",
			requestId: crypto.randomUUID(),
			sessionId: null,
			teamId: null,
			timestamp: new Date().toISOString(),
			payload: {
				role,
				clientId,
				clientVersion: "local-signal-test",
				deviceToken,
			},
		}),
	);

	const helloResult = await waitForMessage(client, (message) => message.type === "CLIENT_HELLO_RESULT");
	if (helloResult.payload?.accepted !== true) {
		throw new Error(`${role} was not accepted by the Worker.`);
	}

	await waitForMessage(client, (message) => message.type === "STATE_SYNC");
	return client;
}

try {
	const [ar, hardware] = await Promise.all([
		connectClient("AR", "local-ar-01", arDeviceToken, "A"),
		connectClient("HARDWARE", "local-hardware-01", hardwareDeviceToken),
	]);

	if (connectionOnly) {
		await Promise.all([ar, hardware].map(async (client) => {
			client.socket.send(JSON.stringify({
				protocolVersion: "0.1", type: "STATE_SYNC_REQUESTED", requestId: crypto.randomUUID(),
				sessionId: client.role === "AR" ? sessionId : null,
				teamId: client.role === "AR" ? "A" : null,
				timestamp: new Date().toISOString(), payload: {},
			}));
			const sync = await waitForMessage(client, (message) => message.type === "STATE_SYNC");
			if (sync.payload?.role !== client.role ||
				sync.sessionId !== (client.role === "AR" ? sessionId : null) ||
				sync.teamId !== (client.role === "AR" ? "A" : null)) {
				throw new Error(`${client.role} received an invalid STATE_SYNC response.`);
			}
			console.log(`PASS: ${client.role} WebSocket CLIENT_HELLO / RESULT and STATE_SYNC_REQUESTED / STATE_SYNC.`);
		}));
		console.log("PASS: bidirectional WebSocket communication; no HTTP test-trigger API was called.");
	} else {
		const response = await fetch(`${baseUrl}/_test/sessions/${encodeURIComponent(sessionId)}/interference/start`, {
			method: "POST",
			headers: { "X-Test-Signal-Token": testSignalToken },
		});
		if (!response.ok) {
			throw new Error(`Test signal request failed: ${response.status} ${await response.text()}`);
		}

		const [arEvent, hardwareEvent] = await Promise.all([
			waitForMessage(ar, (message) => message.type === "INTERFERENCE_STARTED"),
			waitForMessage(hardware, (message) => message.type === "INTERFERENCE_STARTED"),
		]);

		for (const [role, message] of [["AR", arEvent], ["HARDWARE", hardwareEvent]]) {
			if (message.sessionId !== sessionId || message.teamId !== null || message.payload?.phase !== "INTERFERENCE") {
				throw new Error(`${role} received an invalid INTERFERENCE_STARTED message.`);
			}
		}
		console.log(`PASS: INTERFERENCE_STARTED was received by AR and HARDWARE for ${sessionId}.`);
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
} finally {
	for (const socket of sockets) socket.close();
}
