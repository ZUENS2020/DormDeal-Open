function printable(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function trackProtocolErrors(app, errors) {
  if (!app?.connection || typeof app.connection.on !== "function") {
    errors.push("protocol_error_channel_unavailable");
    throw new Error("protocol_error_channel_unavailable");
  }
  app.connection.on("error", (event) => errors.push(printable(event)));
  return app;
}

module.exports = { trackProtocolErrors };
