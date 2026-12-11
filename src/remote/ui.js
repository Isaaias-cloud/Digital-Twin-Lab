function text(selector, value) {
  const node = document.querySelector(selector);
  if (node) node.textContent = value;
}

function status(selector, value) {
  const node = document.querySelector(selector);
  if (!node) return;
  node.textContent = value;
  node.dataset.state = String(value).toLowerCase();
}

export function renderRemoteState(state) {
  const login = document.querySelector("#remote-login");
  const session = document.querySelector("#remote-session");
  if (login) login.hidden = state.authenticated;
  if (session) session.hidden = !state.authenticated;
  text("#remote-user", state.user ? String(state.user.email ?? state.user.nombre ?? state.user.username ?? "Usuario autenticado") : "Sin sesión");
  text("#remote-feedback", state.feedback);
  status("#remote-api", state.api);
  status("#remote-rds", state.rds);
  status("#remote-wss", state.wss);
  status("#remote-physical", state.physical);
  text("#remote-command", state.lastCommand ? `${state.lastCommand.command?.nombre ?? "Comando no resuelto"} · ${state.lastCommand.origin}` : "Sin comando recibido");
  text("#remote-motion", state.virtual?.status ?? "STOPPED");
  text("#remote-light", state.virtual?.lightOn ? "ENCENDIDO" : "APAGADO");
  const list = document.querySelector("#remote-events");
  if (list) {
    list.replaceChildren(...state.events.map((event) => {
      const item = document.createElement("li");
      item.textContent = `${event.message} · ${new Date(event.at).toLocaleTimeString()}`;
      return item;
    }));
  }
  const select = document.querySelector("#remote-vehicle");
  if (select && state.vehicles.length && select.options.length !== state.vehicles.length) {
    select.replaceChildren(...state.vehicles.map((vehicle) => {
      const option = document.createElement("option");
      option.value = String(vehicle.id_vehiculo); option.textContent = `${vehicle.nombre} · ${vehicle.id_vehiculo}`;
      option.selected = Number(vehicle.id_vehiculo) === Number(state.selectedVehicle?.id_vehiculo);
      return option;
    }));
  }
}

export function mountRemotePanel({ controller }) {
  const form = document.querySelector("#remote-login");
  const password = document.querySelector("#remote-password");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = document.querySelector("#remote-email")?.value.trim();
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try { await controller.login(email, password?.value ?? ""); }
    catch (error) { controller.state.feedback = `No se inició la sesión: ${error.message}`; controller.emit({ type: "login-error" }); }
    finally { if (password) password.value = ""; button.disabled = false; }
  });
  document.querySelector("#remote-logout")?.addEventListener("click", () => controller.logout());
  document.querySelector("#remote-vehicle")?.addEventListener("change", (event) => controller.selectVehicle(Number(event.target.value)).catch((error) => { controller.state.feedback = error.message; controller.emit({ type: "vehicle-error" }); }));
  renderRemoteState(controller.snapshot());
}
