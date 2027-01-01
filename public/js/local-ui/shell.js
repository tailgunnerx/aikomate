import { loadGeneralConfig, saveGeneralConfigPatch } from "./config.js";
import { sendBackendMessage, connectBackendWs } from "./transport.js";

let panel, button, config;

const el = (tag, className, parent, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (parent) parent.append(node);
  return node;
};

function field(parent, name, initial, type = "text") {
  const label = el("label", "", parent, name);
  const input = document.createElement(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") input.type = type;
  input.value = initial ?? "";
  label.append(input);
  return input;
}

async function mountShell() {
  if (panel) return panel;
  config = await loadGeneralConfig();

  // Bottom-right launcher button
  button = el("button", "local-launcher", document.body, "AikoMate");
  button.onclick = toggleHomeIsland;

  // Main solid hard-bordered AIRI-layout shell
  panel = el("section", "local-panel airi-shell", document.body);

  // Lock click-through whenever hovering the UI
  const lockUi = () => window.electronAPI?.setClickLock?.(true);
  const unlockUi = () => window.__syncViewerClickLock?.();
  button.addEventListener("pointerenter", lockUi);
  button.addEventListener("pointerleave", unlockUi);
  panel.addEventListener("pointerenter", lockUi);
  panel.addEventListener("pointermove", lockUi);
  panel.addEventListener("pointerleave", unlockUi);
  window.electronAPI?.setClickLock?.(true);

  // === LEFT VERTICAL RAIL (matching AIRI screenshot) ===
  const rail = el("aside", "airi-rail", panel);
  const railTop = el("div", "airi-rail-group", rail);
  const railHideBtn = el("button", "airi-rail-btn", railTop, "◉");
  railHideBtn.title = "Hide / Show Avatar";
  const railImportBtn = el("button", "airi-rail-btn", railTop, "+");
  railImportBtn.title = "Import VRM";

  const railAvatars = el("div", "airi-rail-avatars", rail);

  const railBottom = el("div", "airi-rail-group", rail);
  const railSettingsBtn = el("button", "airi-rail-btn", railBottom, "⚙");
  railSettingsBtn.title = "Local AI & Avatar Manager";

  // === RIGHT MAIN COLUMN ===
  const main = el("div", "airi-main", panel);

  // Top Header (draggable)
  const heading = el("header", "airi-header", main);
  const headerLeft = el("div", "airi-header-identity", heading);
  const headerBadge = el("div", "airi-avatar-badge", headerLeft, "A");
  const headerText = el("div", "airi-header-text", headerLeft);
  const headerName = el("strong", "", headerText, config.name || "AikoMate");
  const headerSub = el("span", "airi-header-sub", headerText, "Local · Ollama");

  const headerActions = el("div", "airi-header-actions", heading);
  const topHideBtn = el("button", "airi-icon-btn", headerActions, "Hide");
  topHideBtn.title = "Hide / Show Avatar";
  const closeBtn = el("button", "airi-icon-btn", headerActions, "×");
  closeBtn.title = "Close Panel";
  closeBtn.onclick = closeHomeIsland;

  // Drag panel by header
  const drag = { x: 0, y: 0, left: 0, top: 0, active: false };
  heading.onpointerdown = (event) => {
    if (event.target.closest("button")) return;
    Object.assign(drag, {
      x: event.clientX,
      y: event.clientY,
      left: panel.offsetLeft,
      top: panel.offsetTop,
      active: true,
    });
    heading.setPointerCapture(event.pointerId);
  };
  heading.onpointermove = (event) => {
    if (drag.active) {
      panel.style.left = `${drag.left + event.clientX - drag.x}px`;
      panel.style.top = `${drag.top + event.clientY - drag.y}px`;
    }
  };
  heading.onpointerup = () => {
    drag.active = false;
  };

  // Avatar visibility toggle helper
  let avatarHidden = false;
  const toggleAvatarVisibility = () => {
    avatarHidden = !avatarHidden;
    document.querySelectorAll("canvas").forEach((c) => {
      c.style.visibility = avatarHidden ? "hidden" : "visible";
    });
    topHideBtn.textContent = avatarHidden ? "Show" : "Hide";
    railHideBtn.classList.toggle("is-active", avatarHidden);
    window.__syncViewerClickLock?.();
  };
  topHideBtn.onclick = toggleAvatarVisibility;
  railHideBtn.onclick = toggleAvatarVisibility;

  // Scrollable Chat Transcript
  const transcript = el("div", "airi-transcript", main);
  const statusCard = el("div", "airi-status-card", transcript);
  const status = el("p", "airi-status-text", statusCard, "Ready — local Ollama connected.");
  status.setAttribute("role", "status");

  // Collapsible Drawer (Avatar Manager + Local AI Settings)
  const drawer = el("details", "airi-drawer", main);
  const drawerSummary = el("summary", "", drawer, "Avatar Manager & Settings");

  // Avatar roster inside drawer
  const emptyScene = el("p", "airi-empty", drawer, "Import a VRM to add a desktop companion.");
  const avatarLabel = el("label", "", drawer, "Active Character");
  const avatarSelect = el("select", "", avatarLabel);
  avatarSelect.onchange = async () => {
    try {
      updateRoster(await saveGeneralConfigPatch({ focusedAvatarId: avatarSelect.value }));
    } catch (error) {
      status.textContent = error.message;
    }
  };

  const managerList = el("div", "avatar-manager-list", drawer);

  const importButton = el("button", "airi-btn-primary", drawer, "+ Import VRM");
  const runImport = async () => {
    importButton.disabled = true;
    railImportBtn.disabled = true;
    try {
      const updated = await window.electronAPI.importAvatar();
      if (updated) {
        updateRoster(updated);
        status.textContent = "Character imported.";
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      importButton.disabled = false;
      railImportBtn.disabled = false;
    }
  };
  importButton.onclick = runImport;
  railImportBtn.onclick = runImport;

  // Local AI settings inside same drawer
  const settingsWrap = el("div", "airi-settings-section", drawer);
  const providerLabel = el("label", "", settingsWrap, "Provider");
  const provider = el("select", "", providerLabel);
  for (const pName of ["ollama", "lmstudio"]) {
    const opt = el("option", "", provider, pName === "ollama" ? "Ollama" : "LM Studio");
    opt.value = pName;
  }
  provider.value = config.provider || "ollama";
  const endpoint = field(
    settingsWrap,
    "Local server URL",
    config[provider.value]?.base_url || "http://localhost:11434",
  );
  const model = field(settingsWrap, "Model", config[provider.value]?.model || "");
  provider.onchange = () => {
    endpoint.value =
      config[provider.value]?.base_url ||
      (provider.value === "ollama" ? "http://localhost:11434" : "http://127.0.0.1:1234/v1");
    model.value = config[provider.value]?.model || "";
  };
  const name = field(settingsWrap, "Character name", config.name || "AikoMate");
  const personality = field(
    settingsWrap,
    "Personality",
    config.currentPersonality || "",
    "textarea",
  );
  const save = el("button", "airi-btn-primary", settingsWrap, "Save Settings");
  save.onclick = async () => {
    try {
      const patch = {
        provider: provider.value,
        [provider.value]: {
          base_url: endpoint.value.trim(),
          model: model.value.trim(),
        },
        name: name.value.trim() || "AikoMate",
        currentPersonality: personality.value,
      };
      if (config.focusedAvatarId) {
        patch.avatars = config.avatars.map((avatar) =>
          avatar.id === config.focusedAvatarId
            ? { ...avatar, name: patch.name, personality: patch.currentPersonality }
            : avatar,
        );
      }
      updateRoster(await saveGeneralConfigPatch(patch));
      status.textContent = "Settings saved locally.";
    } catch (error) {
      status.textContent = error.message;
    }
  };
  const quit = el("button", "airi-btn-danger", settingsWrap, "Quit AikoMate");
  quit.onclick = () => window.electronAPI.quitApp();

  railSettingsBtn.onclick = () => {
    drawer.open = !drawer.open;
    railSettingsBtn.classList.toggle("is-active", drawer.open);
  };

  // === BOTTOM COMPOSER (matching AIRI screenshot) ===
  const composer = el("div", "airi-composer", main);
  const input = document.createElement("textarea");
  input.className = "airi-input";
  input.placeholder = "Say something...";
  input.rows = 2;
  composer.append(input);

  const composerBar = el("div", "airi-composer-bar", composer);
  const composerLeft = el("div", "airi-composer-left", composerBar);
  let attachedImage = null;
  const attach = el("button", "airi-icon-btn", composerLeft, "Attach");
  attach.title = "Attach screen/window";
  attach.onclick = async () => {
    try {
      attachedImage = await window.electronAPI.captureLocalImage();
      attach.textContent = attachedImage ? "Attached" : "Attach";
      attach.classList.toggle("is-active", Boolean(attachedImage));
    } catch (error) {
      status.textContent = error.message;
    }
  };

  const groupLabel = el("label", "airi-group-toggle", composerLeft);
  const group = document.createElement("input");
  group.type = "checkbox";
  groupLabel.append(group, document.createTextNode(" Group"));

  const stop = el("button", "airi-icon-btn", composerLeft, "Stop");
  stop.onclick = () => {
    void sendBackendMessage({ type: "cancel_active_turn" }).catch((err) => {
      status.textContent = err.message;
    });
  };

  const composerRight = el("div", "airi-composer-right", composerBar);
  const microphone = el("button", "airi-mic-btn", composerRight, "Mic");
  microphone.title = "Record voice";
  const send = el("button", "airi-send-btn", composerRight, "↑");
  send.title = "Send message";

  const addMessage = (role, text) => {
    const bubble = el(
      "div",
      role === "user" ? "airi-bubble airi-bubble-user" : "airi-bubble airi-bubble-ai",
      transcript,
      text,
    );
    transcript.scrollTop = transcript.scrollHeight;
    return bubble;
  };

  const submitMessage = async () => {
    const text = input.value.trim();
    if (!text) return;
    send.disabled = true;
    input.value = "";
    status.textContent = "Thinking…";
    addMessage("user", text);
    try {
      const result = await sendBackendMessage({
        type: group.checked ? "submit_group_turn" : "submit_text_turn",
        text,
        image: attachedImage,
      });
      attachedImage = null;
      attach.textContent = "Attach";
      attach.classList.remove("is-active");
      if (!result.ok) throw new Error(result.error || "Local reply failed.");
      for (const turn of result.turns || [{ name: result.name, reply_text: result.reply_text }]) {
        addMessage("ai", turn.reply_text);
      }
      status.textContent = result.speechWarning || "Ready";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      send.disabled = false;
      input.focus();
    }
  };

  send.onclick = submitMessage;
  input.onkeydown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submitMessage();
    }
  };

  let recorder, stream, chunks = [];
  microphone.onclick = async () => {
    if (recorder && recorder.state === "recording") {
      recorder.stop();
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => chunks.push(event.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        microphone.textContent = "Mic";
        microphone.classList.remove("is-active");
        send.disabled = true;
        status.textContent = "Transcribing locally…";
        try {
          const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
          let raw = "";
          for (let offset = 0; offset < bytes.length; offset += 32768) {
            raw += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
          }
          const result = await sendBackendMessage({
            type: "submit_audio_turn",
            audio: btoa(raw),
          });
          if (!result.ok) throw new Error(result.error || "Local transcription failed.");
          addMessage("user", result.transcript);
          addMessage("ai", result.reply_text);
          status.textContent = result.speechWarning || "Ready";
        } catch (error) {
          status.textContent = error.message;
        } finally {
          send.disabled = false;
        }
      };
      recorder.start();
      microphone.textContent = "Stop";
      microphone.classList.add("is-active");
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      status.textContent = error.message;
    }
  };

  function updateRoster(next) {
    const previousFocus = config.focusedAvatarId;
    config = next;
    const avatars = config.avatars || [];
    const focused = avatars.find((avatar) => avatar.id === config.focusedAvatarId);

    // Header badge & name
    const activeTitle = focused?.name || config.name || "AikoMate";
    headerName.textContent = activeTitle;
    headerBadge.textContent = activeTitle.slice(0, 1).toUpperCase();
    headerSub.textContent = `${config.provider || "ollama"} · ${config[config.provider || "ollama"]?.model || "no model"}`;

    // Left rail avatar icons
    railAvatars.replaceChildren(
      ...avatars.map((avatar) => {
        const isActive = avatar.id === config.focusedAvatarId;
        const b = el(
          "button",
          `airi-rail-avatar${isActive ? " is-active" : ""}`,
          railAvatars,
          (avatar.name || "A").slice(0, 1).toUpperCase(),
        );
        b.title = avatar.name || avatar.id;
        b.onclick = async () => {
          try {
            updateRoster(await saveGeneralConfigPatch({ focusedAvatarId: avatar.id }));
          } catch (error) {
            status.textContent = error.message;
          }
        };
        return b;
      }),
    );

    // Dropdown
    avatarSelect.replaceChildren(
      ...avatars.map((avatar) => new Option(avatar.name || avatar.id, avatar.id)),
    );
    avatarSelect.value = config.focusedAvatarId || "";
    avatarLabel.hidden = !avatars.length;
    emptyScene.hidden = avatars.length > 0;
    drawerSummary.textContent = `Avatar Manager (${avatars.length}) & Settings`;

    // Manager list
    managerList.replaceChildren(
      ...avatars.map((avatar) => {
        const row = el("div", "avatar-manager-row", managerList);
        const isActive = avatar.id === config.focusedAvatarId;
        el(
          "span",
          "avatar-manager-name",
          row,
          (avatar.name || avatar.id) + (isActive ? " (Active)" : ""),
        );
        const actions = el("span", "avatar-manager-actions", row);
        if (!isActive) {
          const useBtn = el("button", "", actions, "Use");
          useBtn.onclick = async () => {
            try {
              updateRoster(await saveGeneralConfigPatch({ focusedAvatarId: avatar.id }));
              status.textContent = `Switched to ${avatar.name || "avatar"}.`;
            } catch (error) {
              status.textContent = error.message;
            }
          };
        }
        const removeBtn = el("button", "airi-btn-danger", actions, "Remove");
        removeBtn.onclick = async () => {
          try {
            const remaining = config.avatars.filter((item) => item.id !== avatar.id);
            const nextFocus =
              config.focusedAvatarId === avatar.id
                ? remaining[0]?.id || null
                : config.focusedAvatarId;
            updateRoster(
              await saveGeneralConfigPatch({
                avatars: remaining,
                focusedAvatarId: nextFocus,
              }),
            );
            status.textContent = `Removed ${avatar.name || "avatar"}.`;
          } catch (error) {
            status.textContent = error.message;
          }
        };
        return row;
      }),
    );

    group.disabled = avatars.length < 2;
    if (group.disabled) group.checked = false;
    if (previousFocus !== config.focusedAvatarId) {
      name.value = focused?.name || config.name || "AikoMate";
      personality.value = focused?.personality || config.currentPersonality || "";
    }
  }

  updateRoster(config);
  window.electronAPI.onJsonUpdated(({ generalConfig }) => updateRoster(generalConfig));
  void connectBackendWs().catch((error) => {
    status.textContent = error.message;
  });
  return panel;
}

export async function openHomeIsland() {
  await initHomeIslandShell();
  panel.hidden = false;
}
export function closeHomeIsland() {
  if (panel) panel.hidden = true;
}
export function toggleHomeIsland() {
  if (!panel || panel.hidden) void openHomeIsland();
  else closeHomeIsland();
}
export const isHomeIslandVisible = () => Boolean(panel && !panel.hidden);
export const getHomeIslandMode = () => (isHomeIslandVisible() ? "open" : "closed");
export const isHomeIslandPanelTarget = (target) =>
  Boolean(target?.closest?.(".local-panel, .local-launcher, .local-error"));
export const isHomeIslandDropZoneVisible = () => false;
export function refreshHomeIslandDropZonePosition() {}

let mounting;
export function initHomeIslandShell() {
  return (mounting ||= mountShell());
}
