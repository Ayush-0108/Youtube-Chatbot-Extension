const BACKEND_URL = "http://localhost:8000";
let currentVideoId = null;
let isLoading = false;

const initBtn = document.getElementById("initBtn");
const initBtnText = document.getElementById("initBtnText");
const askBtn = document.getElementById("askBtn");
const questionInput = document.getElementById("questionInput");
const chatDiv = document.getElementById("chat");
const welcomeScreen = document.getElementById("welcomeScreen");
const mainContainer = document.getElementById("mainContainer");

function addMessage(text, sender, isMarkdown = false) {
  const msg = document.createElement("div");
  msg.className = `message ${sender}`;
  
  if (isMarkdown) {
    msg.innerHTML = marked.parse(text);
  } else {
    msg.textContent = text;
  }
  
  chatDiv.appendChild(msg);
  mainContainer.scrollTop = mainContainer.scrollHeight;
  return msg;
}

function showTypingIndicator() {
  const typingDiv = document.createElement("div");
  typingDiv.className = "typing-indicator";
  typingDiv.id = "typingIndicator";
  typingDiv.innerHTML = "<span></span><span></span><span></span>";
  chatDiv.appendChild(typingDiv);
  mainContainer.scrollTop = mainContainer.scrollHeight;
}

function removeTypingIndicator() {
  const typingDiv = document.getElementById("typingIndicator");
  if (typingDiv) typingDiv.remove();
}

async function getCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Save chat history to Chrome Storage
async function saveHistory(videoId, messages) {
  if (!videoId) return;
  await chrome.storage.local.set({ [`chat_${videoId}`]: messages });
}

// Load chat history from Chrome Storage
async function loadHistory(videoId) {
  const result = await chrome.storage.local.get(`chat_${videoId}`);
  return result[`chat_${videoId}`] || [];
}

// Automatically load video and history
async function autoLoadVideo() {
  const tab = await getCurrentTab();
  if (!tab.url || !tab.url.includes("youtube.com/watch")) {
    initBtnText.textContent = "Not a YouTube Video";
    initBtn.disabled = true;
    return;
  }

  const urlParams = new URLSearchParams(new URL(tab.url).search);
  const videoId = urlParams.get("v");

  if (videoId === currentVideoId) return; // Already loaded this video

  currentVideoId = videoId;
  initBtnText.textContent = "Loading...";
  initBtn.disabled = true;

  // 1. Load Chat History First
  const history = await loadHistory(videoId);
  
  if (history.length > 0) {
    welcomeScreen.style.display = "none";
    chatDiv.style.display = "flex";
    chatDiv.innerHTML = ""; // Clear old messages
    history.forEach(msg => {
      addMessage(msg.content, msg.role, msg.role === 'bot');
    });
  } else {
    welcomeScreen.style.display = "flex";
    chatDiv.style.display = "none";
    chatDiv.innerHTML = "";
  }

  // 2. Initialize Backend (Fetch Transcript)
  try {
    const res = await fetch(`${BACKEND_URL}/init`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: tab.url, video_id: videoId }),
    });
    const data = await res.json();
    
    if (data.success) {
      initBtnText.textContent = "Video Loaded";
      initBtn.classList.add("active");
      askBtn.disabled = false;
      questionInput.disabled = false;
    } else {
      initBtnText.textContent = "No Transcript";
    }
  } catch (e) {
    initBtnText.textContent = "Server Error";
  }
  initBtn.disabled = false;
}

// Listen for tab changes (Auto-load trigger)
chrome.tabs.onActivated.addListener(autoLoadVideo);
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url && changeInfo.url.includes("youtube.com/watch")) {
    autoLoadVideo();
  }
});

// Run on side panel open
autoLoadVideo();

// Handle Sending Message
async function askQuestion(question) {
  if (isLoading || !currentVideoId) return;
  
  const text = question || questionInput.value.trim();
  if (!text) return;

  // Hide welcome screen, show chat
  if (welcomeScreen.style.display !== "none") {
    welcomeScreen.style.display = "none";
    chatDiv.style.display = "flex";
  }

  addMessage(text, "user");
  questionInput.value = "";
  askBtn.disabled = true;
  isLoading = true;
  
  showTypingIndicator();

  // Fetch current history to send to backend
  const currentHistory = await loadHistory(currentVideoId);
  const historyForBackend = currentHistory.map(m => ({
    role: m.role,
    content: m.content
  }));

  try {
    const res = await fetch(`${BACKEND_URL}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        question: text, 
        video_id: currentVideoId,
        chat_history: historyForBackend 
      }),
    });
    const data = await res.json();
    
    removeTypingIndicator();
    
    if (data.answer) {
      addMessage(data.answer, "bot", true);
      
      // Save to Chrome Storage
      currentHistory.push({ role: "user", content: text });
      currentHistory.push({ role: "bot", content: data.answer });
      await saveHistory(currentVideoId, currentHistory);
    } else {
      addMessage("Error: " + (data.error || "Unknown error"), "bot");
    }
  } catch (e) {
    removeTypingIndicator();
    addMessage("Error: " + e.message, "bot");
  }

  askBtn.disabled = false;
  isLoading = false;
  questionInput.focus();
}

// Event Listeners
askBtn.addEventListener("click", () => askQuestion());
questionInput.addEventListener("keypress", (e) => {
  if (e.key === "Enter") askQuestion();
});

// Suggestion Chips
document.querySelectorAll(".chip").forEach(chip => {
  chip.addEventListener("click", () => {
    const question = chip.getAttribute("data-question");
    askQuestion(question);
  });
});