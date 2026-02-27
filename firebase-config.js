/**
 * Clean City - Firebase Production Configuration
 * 
 * TO DEPLOY FOR REAL LIFE:
 * 1. Create a project at https://console.firebase.google.com/
 * 2. Add a Web App and paste your config keys below.
 * 3. Add these scripts to your HTML <head>:
 *    <script src="https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js"></script>
 *    <script src="https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore-compat.js"></script>
 *    <script src="https://www.gstatic.com/firebasejs/10.7.1/firebase-auth-compat.js"></script>
 */

const firebaseConfig = {
    apiKey: "YOUR_API_KEY",
    authDomain: "your-project.firebaseapp.com",
    projectId: "your-project",
    storageBucket: "your-project.appspot.com",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_APP_ID"
};

// Initialize Firebase if the SDK is loaded
let db = null;
let auth = null;

if (typeof firebase !== 'undefined') {
    try {
        firebase.initializeApp(firebaseConfig);
        db = firebase.firestore();
        auth = firebase.auth();
    } catch (e) {
        console.error("Firebase init failed:", e);
    }
} else {
    console.warn("Firebase SDK not loaded. Running in local persistence mode.");
}

window.db = db;
window.auth = auth;
window.firebaseConfig = firebaseConfig;
window.isProduction = true;
