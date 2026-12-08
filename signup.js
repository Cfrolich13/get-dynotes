// Update emails, on the landing page and at the end of the setup guide: sign up without leaving the page. Kit answers with JSON and allows requests
// from any site, as its own embed script (ck.5.js) relies on, with status "success", "failed"
// (with messages), or "quarantined" (a suspicious signup Kit wants to check, as with a
// CAPTCHA). Quarantined and anything unexpected fall back to the plain form post, which lands
// on Kit's page where that check happens, so a signup is never lost.
const signup = document.getElementById("signup");
const signupMessage = document.getElementById("signup-message");
const signupButton = signup.querySelector("button");

function showSignupDone(text) {
  const done = document.createElement("p");
  done.className = "dn-body signup-done";
  done.setAttribute("role", "status");
  done.textContent = text;
  signup.replaceWith(done);
}

signup.addEventListener("submit", async (event) => {
  event.preventDefault();
  signupMessage.textContent = "";
  signupButton.disabled = true;
  signupButton.textContent = "Signing up…";
  try {
    const response = await fetch(signup.action, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new FormData(signup),
    });
    const result = await response.json();
    if (result.status === "success") {
      showSignupDone("Check your email and tap the link to confirm. Then you're on the list.");
      return;
    }
    if (result.status === "failed") {
      const reason = result.errors?.messages?.[0] ?? "That didn't go through.";
      signupMessage.textContent = `${reason.replace(/\.$/, "")}. Check it and try again.`;
      signupButton.disabled = false;
      signupButton.textContent = "Sign up";
      return;
    }
    throw new Error(`Unexpected answer from Kit: ${JSON.stringify(result)}`);
  } catch {
    signup.submit();
  }
});

// Kit sends people here with ?subscribed after they confirm by email.
if (new URLSearchParams(location.search).has("subscribed")) {
  showSignupDone("You're subscribed. I'll only email you about major updates, once a week at most.");
  document.getElementById("updates")?.scrollIntoView();
}
