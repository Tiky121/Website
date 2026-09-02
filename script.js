// Select theme button and add event listener for theme toggle
const themeButton = document.getElementById('theme-button');
const body = document.body;

// Function to update theme icon
function updateThemeIcon() {
    if (document.body.classList.contains('dark-mode')) {
        themeButton.innerHTML = '<img src="icons/sun.png" alt="Sun Icon" width="24" height="24">'; // Sun icon for dark mode
    } else {
        themeButton.innerHTML = '<img src="icons/moon.png" alt="Moon Icon" width="24" height="24">'; // Moon icon for light mode
    }
}

// Load saved theme from localStorage if available
document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll('.current-year').forEach((element) => {
        element.textContent = new Date().getFullYear();
    });

    const ageElement = document.getElementById('age');
    if (ageElement) {
        const today = new Date();
        const birthYear = 1995;
        const birthMonth = 7; // August (months are zero-based)
        const birthDay = 20;
        let age = today.getFullYear() - birthYear;

        if (
            today.getMonth() < birthMonth ||
            (today.getMonth() === birthMonth && today.getDate() < birthDay)
        ) {
            age--;
        }

        ageElement.textContent = age;
    }

    const savedTheme = localStorage.getItem('theme');
    if (savedTheme) {
        body.classList.add(savedTheme);
    }
    updateThemeIcon(); // Set the initial icon based on saved theme

    // Toggle theme on button click
    themeButton.addEventListener('click', () => {
        body.classList.toggle('dark-mode');
        const currentTheme = body.classList.contains('dark-mode') ? 'dark-mode' : 'light-mode';
        localStorage.setItem('theme', currentTheme);
        updateThemeIcon(); // Update the icon when the theme changes
    });
});

// Tab functionality
function openTab(event, tabName) {
    const tabContents = document.getElementsByClassName("tab-content");
    for (let i = 0; i < tabContents.length; i++) {
        tabContents[i].style.display = "none";
    }

    const tabLinks = document.getElementsByClassName("tab-link");
    for (let i = 0; i < tabLinks.length; i++) {
        tabLinks[i].classList.remove("active");
        tabLinks[i].setAttribute("aria-selected", "false");
    }

    document.getElementById(tabName + "-content").style.display = "block";
    event.currentTarget.classList.add("active");
    event.currentTarget.setAttribute("aria-selected", "true");
}

