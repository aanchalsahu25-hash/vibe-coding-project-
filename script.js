const IS_LOCALHOST = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

// Service worker policy:
// - localhost/dev: disable to keep instant reload behavior
// - production: register with fresh update checks
if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
        try {
            if (IS_LOCALHOST) {
                const registrations = await navigator.serviceWorker.getRegistrations();
                await Promise.all(registrations.map(reg => reg.unregister()));

                if ('caches' in window) {
                    const keys = await caches.keys();
                    await Promise.all(keys.map(key => caches.delete(key)));
                }
                console.log('SW disabled on localhost');
                return;
            }

            const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
            reg.update();
            console.log('SW Registered');
        } catch (err) {
            console.log('SW Error:', err);
        }
    });
}

// Status Constants
const STATUS = {
    PENDING: "Pending",
    IN_PROGRESS: "In Progress",
    RESOLVED: "Resolved",
    REJECTED: "Rejected"
};

// -------------------------------------------------------------------------
// DATABASE BRIDGE (Firebase / Local Fallback)
// -------------------------------------------------------------------------
const AppDB = {
    async saveReport(reportData) {
        const report = {
            ...reportData,
            id: Date.now().toString(),
            status: STATUS.PENDING,
            timestamp: new Date().getTime(),
            date: new Date().toISOString().split('T')[0]
        };

        // Always save locally first so UI never hangs on slow network/Firebase.
        this.saveLocal(report);

        if (window.db && navigator.onLine) {
            window.db.collection("reports").add(report).catch((e) => {
                console.error("Firebase async save failed:", e);
                this.pushOfflineQueue(report);
            });
        }
        return report;
    },

    saveLocal(report) {
        try {
            const reports = JSON.parse(localStorage.getItem("reports")) || [];
            reports.push(report);
            localStorage.setItem("reports", JSON.stringify(reports));

            if (!navigator.onLine) this.pushOfflineQueue(report);
        } catch (e) { console.error("Local save failed:", e); }
    },

    pushOfflineQueue(report) {
        try {
            let queue = JSON.parse(localStorage.getItem("offlineQueue")) || [];
            const exists = queue.some(item => item.id === report.id);
            if (!exists) {
                queue.push(report);
                localStorage.setItem("offlineQueue", JSON.stringify(queue));
            }
        } catch (e) {
            console.error("Queue update failed:", e);
        }
    },

    async getReports() {
        const localReports = JSON.parse(localStorage.getItem("reports")) || [];

        if (window.db) {
            try {
                const snapshot = await window.db.collection("reports").orderBy("timestamp", "desc").get();
                const remoteReports = snapshot.docs.map(doc => {
                    const data = doc.data() || {};
                    return {
                        ...data,
                        id: data.id || doc.id,
                        docId: doc.id
                    };
                });

                const merged = new Map();
                localReports.forEach(item => merged.set(item.id, item));
                remoteReports.forEach(item => merged.set(item.id, { ...merged.get(item.id), ...item }));
                return Array.from(merged.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            } catch (e) {
                console.error("Firebase fetch failed, fallback to local:", e);
            }
        }
        return localReports;
    },

    async updateStatus(reportId, status, afterImage = "", resolutionNote = "") {
        if (window.db) {
            try {
                let targetRef = window.db.collection("reports").doc(reportId);
                let targetSnap = await targetRef.get();

                // When `reportId` is custom id stored in data, locate matching document.
                if (!targetSnap.exists) {
                    const querySnap = await window.db.collection("reports").where("id", "==", reportId).limit(1).get();
                    if (!querySnap.empty) {
                        targetRef = querySnap.docs[0].ref;
                    }
                }

                await targetRef.update({
                    status: status,
                    afterImage: afterImage,
                    resolutionNote: resolutionNote,
                    updatedAt: new Date().toISOString()
                });
                return true;
            } catch (e) { console.error("Firebase update failed:", e); }
        }

        try {
            const reports = JSON.parse(localStorage.getItem("reports")) || [];
            const idx = reports.findIndex(r => r.id == reportId);
            if (idx !== -1) {
                reports[idx].status = status;
                if (afterImage) reports[idx].afterImage = afterImage;
                reports[idx].resolutionNote = resolutionNote || "";
                localStorage.setItem("reports", JSON.stringify(reports));
                return true;
            }
        } catch (e) { console.error("Local update failed:", e); }
        return false;
    },

    // --- Social Features: Comments ---
    async addComment(reportId, commentData) {
        const comment = {
            ...commentData,
            id: Date.now().toString(),
            timestamp: Date.now()
        };

        if (window.db) {
            try {
                await window.db.collection("reports").doc(reportId).collection("comments").add(comment);
            } catch (e) { console.error("Firebase comment failed:", e); }
        }

        // Local Fallback
        const reports = JSON.parse(localStorage.getItem("reports")) || [];
        const idx = reports.findIndex(r => r.id == reportId);
        if (idx !== -1) {
            if (!reports[idx].comments) reports[idx].comments = [];
            reports[idx].comments.push(comment);
            localStorage.setItem("reports", JSON.stringify(reports));
        }
        return comment;
    },

    // --- Social Features: Direct Messages (DM) ---
    async sendMessage(toUserId, text) {
        const fromUserId = localStorage.getItem("userEmail") || "Guest_" + Date.now();
        const msg = {
            sender: fromUserId,
            receiver: toUserId,
            text: text,
            timestamp: Date.now()
        };

        if (window.db) {
            try {
                await window.db.collection("messages").add(msg);
            } catch (e) { console.error("Firebase DM failed:", e); }
        }

        const msgs = JSON.parse(localStorage.getItem("direct_messages")) || [];
        msgs.push(msg);
        localStorage.setItem("direct_messages", JSON.stringify(msgs));
        return msg;
    }
};

// -------------------------------------------------------------------------
// UI COMPONENTS & THEMES
// -------------------------------------------------------------------------
// Points and Badges (Real Persistence)
const BADGES = [
    { name: "Top Reporter", icon: "🏆", minPoints: 1000 },
    { name: "Clean Hero", icon: "🛡️", minPoints: 500 },
    { name: "Volunteer Star", icon: "⭐", minPoints: 200 },
    { name: "First Responder", icon: "🌱", minPoints: 50 }
];

const translations = {
    en: {
        brand: "CLEAN CITY",
        nav_home: "Dashboard",
        nav_reports: "My Reports",
        nav_rankings: "Rankings",
        nav_tracking: "Live Map",
        btn_report: "Report Waste",
        settings_title: "App Settings",
        visual_theme: "Visual Theme",
        app_lang: "App Language",
        account: "Account Status",
        login: "Log In",
        logout: "Log Out",
        guest: "Guest Mode",
        reset_data: "Hard Reset App",
        welcome_title: "Welcome to Clean City",
        welcome_subtitle: "Nature-first civic platform for cleaner streets.",
        events_title: "Citizen Impact",
        events_subtitle: "Join local NGOs and volunteers in making your city greener. Earn karma points for every hour you contribute.",
        event1_title: "Indravati Riverbank Cleanup",
        event1_desc: "Join the Bastar Green Mission to remove plastic debris from the river banks. Equipment provided.",
        event2_title: "Urban Plantation Drive",
        event2_desc: "Help us plant 500 indigenous trees across Ward 4 and 5. Families and school groups welcome.",
        event_register: "Register for Event",
        event_registered: "Registered!",
        event_cta_title: "Are you an NGO?",
        event_cta_desc: "Post your events and recruit local volunteers.",
        event_partner: "Partner With Us"
    },
    hi: {
        brand: "क्लीन सिटी",
        nav_home: "डैशबोर्ड",
        nav_reports: "मेरी रिपोर्ट",
        nav_rankings: "रैंकिंग",
        nav_tracking: "लाइव मैप",
        btn_report: "रिपोर्ट करें",
        settings_title: "सेटिंग्स",
        visual_theme: "विज़ुअल थीम",
        app_lang: "भाषा",
        account: "खाता स्थिति",
        login: "लॉग इन",
        logout: "लॉग आउट",
        guest: "अतिथि मोड",
        reset_data: "डेटा साफ़ करें",
        welcome_title: "क्लीन सिटी में स्वागत है",
        welcome_subtitle: "सड़कों को साफ़ रखने का आपका अपना मंच।",
        events_title: "नागरिक प्रभाव",
        events_subtitle: "स्थानीय NGO और वालंटियर्स के साथ शहर को साफ़ रखने में जुड़ें।",
        event1_title: "इंद्रावती रिवरबैंक क्लीनअप",
        event1_desc: "नदी किनारे प्लास्टिक सफाई अभियान में शामिल हों।",
        event2_title: "अर्बन प्लांटेशन ड्राइव",
        event2_desc: "वार्ड 4 और 5 में पौधारोपण कार्यक्रम।",
        event_register: "रजिस्टर करें",
        event_registered: "रजिस्टर्ड!",
        event_cta_title: "क्या आप NGO हैं?",
        event_cta_desc: "अपना इवेंट पोस्ट करें और स्थानीय वालंटियर्स जोड़ें।",
        event_partner: "पार्टनर बनें"
    },
    cg: {
        brand: "क्लीन सिटी",
        nav_home: "मुखिया",
        nav_reports: "मोर रिपोर्ट",
        nav_rankings: "रैंकिंग",
        nav_tracking: "लाइव नक्शा",
        btn_report: "कचरा बताओ",
        visual_theme: "रंग रूप",
        app_lang: "बोली",
        account: "खाता स्थिति",
        reset_data: "डेटा साफ",
        settings_title: "सेटिंग",
        welcome_title: "हमार क्लीन सिटी",
        welcome_subtitle: "सफाई बर समाज के संग काम करव.",
        events_title: "नागरिक असर",
        events_subtitle: "NGO अउ वालंटियर संग मिलके शहर चमकावन.",
        event1_title: "इंद्रावती किनारा सफाई",
        event1_desc: "नदी किनारा प्लास्टिक हटाव अभियान.",
        event2_title: "पेड़ लगाव अभियान",
        event2_desc: "वार्ड म पेड़ रोपाई कार्यक्रम.",
        event_register: "जुड़व",
        event_registered: "जुड़ गे",
        event_cta_title: "का तुमन NGO हव?",
        event_cta_desc: "अपन कार्यक्रम पोस्ट करव अउ स्वयंसेवक जोड़व.",
        event_partner: "साथी बनव"
    },
    halbi: {
        brand: "क्लीन सिटी",
        nav_home: "घर",
        nav_reports: "मो रिपोर्ट",
        nav_rankings: "रैंक",
        nav_tracking: "मैप",
        btn_report: "कचरा बोल",
        visual_theme: "थीम",
        app_lang: "भासा",
        settings_title: "सेटिंग",
        account: "खाता",
        reset_data: "डेटा मिटा",
        welcome_title: "क्लीन सिटी म स्वागत",
        welcome_subtitle: "साफ शहर बर सबो मन संग.",
        events_title: "नागरिक असर",
        events_subtitle: "वालंटियर संग सफाई कार्यक्रम म हिस्सा लेव.",
        event1_title: "नदी सफाई कार्यक्रम",
        event1_desc: "नदी किनारे कचरा हटाना.",
        event2_title: "पौधा रोपण कार्यक्रम",
        event2_desc: "वार्ड म पौधा लगाना.",
        event_register: "रजिस्टर",
        event_registered: "रजिस्टर होइस",
        event_cta_title: "NGO हव का?",
        event_cta_desc: "अपन कार्यक्रम पोस्ट करव.",
        event_partner: "पार्टनर बनो"
    },
    gondi: {
        brand: "क्लीन सिटी",
        nav_home: "घर",
        nav_reports: "ना रिपोर्ट",
        nav_rankings: "रैंकिंग",
        nav_tracking: "मैप",
        btn_report: "रिपोर्ट",
        visual_theme: "थीम",
        app_lang: "भाषा",
        settings_title: "सेटिंग",
        account: "खाता",
        reset_data: "डेटा रीसेट",
        welcome_title: "क्लीन सिटी लो स्वागत",
        welcome_subtitle: "सफाई बर सबो लोग संग काम.",
        events_title: "सिटीजन असर",
        events_subtitle: "वालंटियर संग कार्यक्रम म जुड़ो.",
        event1_title: "रिवर क्लीनअप",
        event1_desc: "नदी किनारा सफाई.",
        event2_title: "प्लांटेशन ड्राइव",
        event2_desc: "नया पौधा लगाना.",
        event_register: "रजिस्टर",
        event_registered: "रजिस्टर होगेल",
        event_cta_title: "NGO?",
        event_cta_desc: "इवेंट पोस्ट करो.",
        event_partner: "पार्टनर"
    }
};

const AUTO_TRANSLATIONS = {
    hi: {
        "Dashboard": "Home",
        "My Reports": "Meri Reports",
        "Rankings": "Ranking",
        "Live Map": "Live Naksha",
        "Report Now": "Abhi Report",
        "Submit Report": "Report Submit",
        "Register for Event": "Event Join Karo",
        "Partner With Us": "Partner Bano",
        "No reports found": "Koi report nahi mili",
        "Back to Dashboard": "Home pe wapas",
        "Select Ward / Area": "Ward / Area chuno",
        "Type or click crosshair...": "Type karo ya crosshair click karo..."
    },
    cg: {
        "Dashboard": "Mukhya",
        "My Reports": "Mor Report",
        "Rankings": "Suchi",
        "Live Map": "Live Naksha",
        "Report Now": "Abhi Batao",
        "Submit Report": "Jamaa Karo",
        "Register for Event": "Panjikaran",
        "Partner With Us": "Sathi Bano",
        "No reports found": "Kono report nai",
        "Back to Dashboard": "Mukhya ma wapas",
        "Select Ward / Area": "Ward / Area chuno",
        "Type or click crosshair...": "Type karo ya nishan dabao..."
    },
    halbi: {
        "Dashboard": "Ghar",
        "My Reports": "Mo Report",
        "Rankings": "Rang",
        "Live Map": "Map",
        "Report Now": "Ab Report",
        "Submit Report": "Jama",
        "Register for Event": "Register",
        "Partner With Us": "Partner",
        "No reports found": "Report nai",
        "Back to Dashboard": "Ghar jau",
        "Select Ward / Area": "Area chuno",
        "Type or click crosshair...": "Likho ya crosshair dabao..."
    },
    gondi: {
        "Dashboard": "Home",
        "My Reports": "Na Report",
        "Rankings": "Ranking",
        "Live Map": "Map",
        "Report Now": "Report Karo",
        "Submit Report": "Submit",
        "Register for Event": "Register",
        "Partner With Us": "Partner",
        "No reports found": "Report ledu",
        "Back to Dashboard": "Home vapas",
        "Select Ward / Area": "Area choose",
        "Type or click crosshair...": "Type ya crosshair click"
    }
};

function setLanguage(lang) {
    localStorage.setItem("preferredLang", lang);
    applyTranslations(lang);
    const languageSelect = document.getElementById("settings-lang-select");
    if (languageSelect) languageSelect.value = lang;
    showNotification("Language Updated", `App set to ${lang.toUpperCase()}`);
}

function applyTranslations(lang) {
    const dict = translations[lang] || translations.en;
    document.querySelectorAll("[data-t]").forEach(el => {
        const key = el.getAttribute("data-t");
        if (dict[key]) el.textContent = dict[key];
    });
    applyAutoTranslations(lang);
}

function applyAutoTranslations(lang) {
    const map = AUTO_TRANSLATIONS[lang] || {};
    const targets = document.querySelectorAll("h1,h2,h3,h4,p,a,button,small,strong,span,label,option");

    targets.forEach(el => {
        if (el.hasAttribute("data-t")) return;
        if (el.children.length > 0) return;
        const currentText = el.textContent.trim();
        if (!currentText) return;

        if (!el.dataset.baseText) el.dataset.baseText = currentText;
        const sourceText = el.dataset.baseText;
        el.textContent = map[sourceText] || (lang === "en" ? sourceText : currentText);
    });

    document.querySelectorAll("input[placeholder], textarea[placeholder]").forEach(el => {
        const current = (el.getAttribute("placeholder") || "").trim();
        if (!current) return;
        if (!el.dataset.basePlaceholder) el.dataset.basePlaceholder = current;
        const source = el.dataset.basePlaceholder;
        el.setAttribute("placeholder", map[source] || (lang === "en" ? source : current));
    });
}

function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('userTheme', theme);
    document.querySelectorAll('.theme-btn').forEach(b => b.classList.toggle('active', b.dataset.themeVal === theme));
}

function showNotification(title, message) {
    const toast = document.createElement("div");
    toast.className = "toast-notification";
    toast.style.cssText = `
        position: fixed; bottom: 30px; right: 30px; 
        background: var(--nav-bg); backdrop-filter: blur(20px);
        color: white; padding: 1.5rem; border-radius: 20px;
        border: 1px solid var(--primary); z-index: 9999;
        box-shadow: 0 20px 50px rgba(0,0,0,0.5);
        animation: fadeInUp 0.4s cubic-bezier(0.18, 0.89, 0.32, 1.28) forwards;
    `;
    toast.innerHTML = `<h4 style="color: var(--primary); margin-bottom: 5px;">${title}</h4><p style="font-size: 0.85rem; opacity: 0.8;">${message}</p>`;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 500);
    }, 4000);
}

function goBack() { window.history.length > 1 ? window.history.back() : window.location.href = 'index.html'; }

function toggleSettings() {
    const s = document.getElementById('settings-overlay');
    if (s) s.style.display = s.style.display === 'flex' ? 'none' : 'flex';
}

function createPointsBadge() {
    const navRight = document.querySelector('.nav-links');
    if (!navRight) return null;
    let badge = document.getElementById('user-points-badge');
    if (!badge) {
        badge = document.createElement('div');
        badge.id = 'user-points-badge';
        badge.className = 'nav-badge-item';
        badge.style.cssText = "background: rgba(255,255,255,0.05); padding: 5px 15px; border-radius: 100px; font-weight: 700; border: 1px solid var(--glass-border); font-size: 0.9rem; margin-right: 1rem; display: flex; align-items: center; gap: 8px;";
        navRight.prepend(badge);
    }
    return badge;
}

function updatePointsUI() {
    const pts = parseInt(localStorage.getItem("userPoints") || "0", 10);
    let badge = document.getElementById('user-points-badge');

    // Completely hide points if 0
    if (pts <= 0) {
        if (badge) badge.style.display = 'none';
        const dashPoints = document.getElementById('dashboard-points');
        if (dashPoints) dashPoints.innerText = "--";
        return;
    }

    badge = badge || createPointsBadge();
    if (badge) {
        badge.style.display = 'flex';
        badge.innerHTML = `<i class="fas fa-star" style="color: var(--accent);"></i> ${pts}`;
    }

    const dashPoints = document.getElementById('dashboard-points');
    if (dashPoints) dashPoints.innerText = pts;
}

function updateUserPoints(amount) {
    let pts = parseInt(localStorage.getItem("userPoints") || "0");
    pts += amount;
    localStorage.setItem("userPoints", pts);
    updatePointsUI();
    return pts;
}

function getUserBadges() {
    const pts = parseInt(localStorage.getItem("userPoints") || "0");
    return BADGES.filter(b => pts >= b.minPoints);
}

function handleLoginToggle() {
    const isLoggedIn = localStorage.getItem("userLoggedIn");
    if (isLoggedIn) {
        if (confirm("Are you sure you want to log out?")) {
            localStorage.removeItem("userLoggedIn");
            location.reload();
        }
    } else {
        // Redir to login or mock login
        localStorage.setItem("userLoggedIn", "True");
        showNotification("Success", "Logged in as Official Citizen");
        setTimeout(() => location.reload(), 1000);
    }
}

function injectSettingsModal() {
    if (document.getElementById('settings-overlay')) return;
    const isGuest = !localStorage.getItem("userLoggedIn");
    const currentLang = localStorage.getItem("preferredLang") || "en";

    const modalHTML = `
    <div class="settings-overlay" id="settings-overlay" onclick="if(event.target === this) toggleSettings()">
        <div class="settings-modal" style="background: var(--nav-bg); backdrop-filter: blur(30px); border: 1px solid var(--glass-border); padding: 2.5rem; border-radius: 32px; width: 95%; max-width: 500px; max-height: 90vh; overflow-y: auto;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2rem;">
                <h2 style="margin: 0;" data-t="settings_title">App Settings</h2>
                <button onclick="toggleSettings()" style="background: none; border: none; color: var(--text); cursor: pointer; font-size: 2rem;">&times;</button>
            </div>
            
            <div class="setting-item" style="border-bottom: 1px solid var(--glass-border); padding-bottom: 1.5rem; margin-bottom: 1.5rem;">
                <div style="flex: 1;">
                    <strong data-t="visual_theme">Visual Theme</strong>
                    <div class="theme-options" style="display: flex; gap: 10px; margin-top: 10px;">
                        <button class="theme-btn" data-theme-val="default" onclick="setTheme('default')" style="width: 35px; height: 35px; border-radius: 8px; background: #0f172a; border: 2px solid #38bdf8; cursor: pointer;"></button>
                        <button class="theme-btn" data-theme-val="light" onclick="setTheme('light')" style="width: 35px; height: 35px; border-radius: 8px; background: #f8fafc; border: 2px solid #2563eb; cursor: pointer;"></button>
                        <button class="theme-btn" data-theme-val="midnight" onclick="setTheme('midnight')" style="width: 35px; height: 35px; border-radius: 8px; background: #111; border: 2px solid #f87171; cursor: pointer;"></button>
                    </div>
                </div>
            </div>

            <div class="setting-item" style="border-bottom: 1px solid var(--glass-border); padding-bottom: 1.5rem; margin-bottom: 1.5rem;">
                <strong data-t="app_lang">App Language</strong>
                <select id="settings-lang-select" class="custom-select" onchange="setLanguage(this.value)" style="width: 100%; margin-top: 10px; font-family: inherit;">
                    <option value="en" ${currentLang === 'en' ? 'selected' : ''}>English</option>
                    <option value="hi" ${currentLang === 'hi' ? 'selected' : ''}>Hindi</option>
                    <option value="cg" ${currentLang === 'cg' ? 'selected' : ''}>Chhattisgarhi</option>
                    <option value="halbi" ${currentLang === 'halbi' ? 'selected' : ''}>Halbi</option>
                    <option value="gondi" ${currentLang === 'gondi' ? 'selected' : ''}>Gondi</option>
                </select>
            </div>

            <div class="setting-item" style="border-bottom: 1px solid var(--glass-border); padding-bottom: 1.5rem; margin-bottom: 1.5rem;">
                <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                    <div>
                        <strong data-t="account">Account Status</strong>
                        <p style="font-size: 0.8rem; opacity: 0.6;">${isGuest ? 'Browse as Guest' : 'Verified Profile'}</p>
                    </div>
                    <button class="btn btn-primary" onclick="handleLoginToggle()" style="padding: 10px 20px; font-size: 0.8rem; border-radius: 10px;">
                        ${isGuest ? 'Register / Login' : 'Log Out'}
                    </button>
                </div>
            </div>

            <button class="btn btn-outline" style="width: 100%; color: #ef4444; border-color: #ef4444; border-radius: 15px;" data-t="reset_data" onclick="if(confirm('Reset all data?')) { localStorage.clear(); location.reload(); }">Hard Reset App</button>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHTML);

    // Inject Ticker
    if (!document.querySelector('.footer-ticker')) {
        const tickerHTML = `<div class="footer-ticker"><div class="ticker-content">Clean City: Reporting Waste • Saving Environment • Earning Karma • Building a Sustainable Future for All • </div></div>`;
        document.body.insertAdjacentHTML('beforeend', tickerHTML);
    }
}

function validateReport(reportData) {
    if (!reportData.description || reportData.description.trim().length < 10) {
        return { success: false, message: "Description too short! Minimum 10 characters required." };
    }
    if (!reportData.image || reportData.image.length < 100) {
        return { success: false, message: "Please capture a valid proof image." };
    }
    if (!reportData.location || reportData.location === "Click locate button...") {
        return { success: false, message: "GPS Location is required for municipal verification." };
    }
    return { success: true };
}

// -------------------------------------------------------------------------
// INITIALIZATION
// -------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", function () {
    try {
        injectSettingsModal();
        const savedTheme = localStorage.getItem('userTheme') || 'default';
        const currentLang = localStorage.getItem('preferredLang') || 'en';
        applyTranslations(currentLang);
        setTheme(savedTheme);
        updatePointsUI();

        if (window.auth) {
            window.auth.onAuthStateChanged(user => {
                console.log(user ? "User active: " + user.email : "Guest Mode");
            });
        }

        window.addEventListener('online', async () => {
            const queue = JSON.parse(localStorage.getItem("offlineQueue")) || [];
            if (queue.length > 0 && window.db) {
                showNotification("Syncing", `Uploading ${queue.length} reports...`);
                for (const item of queue) {
                    await window.db.collection("reports").add(item);
                }
                localStorage.removeItem("offlineQueue");
                showNotification("Success", "Sync complete.");
            }
        });
    } catch (e) {
        console.error("Initialization Error:", e);
    }
});

// Expose globals for other pages
window.AppDB = AppDB;
window.validateReport = validateReport;
window.getUserBadges = getUserBadges;
window.updateUserPoints = updateUserPoints;
window.goBack = goBack;
window.toggleSettings = toggleSettings;
window.setTheme = setTheme;
window.setLanguage = setLanguage;
window.applyTranslations = applyTranslations;
window.showNotification = showNotification;
