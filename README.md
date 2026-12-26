# AI Usage Dashboard

See how much you use your AI coding tools, what that usage would cost at API prices, and how it compares with what you pay. Everything runs on your Windows PC: no account to connect, no server.

- **Usage and costs** of Claude Code, Antigravity, Codex, Gemini CLI and the other tools that ccusage recognizes, by day, hour and model.
- **Claude Code in detail:** projects, sessions, context, cache and subagents.
- **Plans and payments** in 30 currencies, with renewal dates and links to the official pages with your limits.
- **Your way:** light or dark theme, custom colors and six languages (English, Italian, French, Spanish, Chinese and Russian).

Press **Update** on the page whenever you want fresh data.

![Home page with sample data](images/home.png)

*The images use made-up data.*

## What it shows

- **Home:** period total, comparison with the previous period, daily chart, projects and models. Click a bar to see the hours of that day.
- **Sessions:** chats ranked by cost, with active time, average context and subagents.
- **Hours:** a map of your usage by weekday and hour.
- **Efficiency:** cache use, average context per request and subagents.
- **Budget:** usage this month, your plans (price in your currency, renewal date and a link to the official page with your limits), other AI payments (monthly, yearly or one-off), value compared with what you pay, and a daily limit. You type in plans and payments yourself: the dashboard does not sign in to any account.

The cost of pauses and the end-of-month forecast are estimates, so they have their own sections.

![Sessions page with sample data](images/sessions.png)

## Requirements

- Windows
- [Node.js](https://nodejs.org) LTS
- Claude Code, already used on this PC

## How to use it

1. Download the project with **Code → Download ZIP** and extract the whole folder.
2. Double-click `AI Usage Dashboard.cmd`.

The first run needs an internet connection to download ccusage. To update the data later, press **Update** on the page and confirm if the browser asks to open a program. The script runs without a window and closes when it has finished.

For this button, `AI Usage Dashboard.cmd` registers the `ai-usage-dashboard:` link for your Windows user. If you move the folder, open the file again. To remove the link, run `reg delete HKCU\Software\Classes\ai-usage-dashboard /f`.

## Language

The dashboard opens in English. Choose another language from the menu at the top right: your browser remembers it.

The texts are in `app/i18n.js`. To add a language, add it to `LANGS` and `LOCALES`, then add its translation at the end of every entry.

## Colors

The palette button at the top opens **Appearance**: choose the light or dark theme, the background, and the color of the bars and of each tool. Text adapts to the background, and a warning appears if a color is hard to see or too similar to another. Your browser remembers it.

## Privacy

Your usage stays on your PC. The script only goes online to download [ccusage](https://github.com/ryoppippi/ccusage), the model prices from [LiteLLM](https://github.com/BerriAI/litellm) and the exchange rates of the [European Central Bank](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), and it turns off ccusage telemetry.

`app/data.js` contains costs, project names and chat titles. Git ignores it: do not share it.

## Settings file (optional)

Copy `app/settings.example.json` to `app/settings.json` and edit it:

- `language`: the language used until you choose one from the menu (`en`, `it`, `fr`, `es`, `zh`, `ru`).
- `groups`: shows several folders as one project. The name to show is on the left, the text to look for in the folder name is on the right.

## Limits

- Costs are estimates at API prices, not what a subscription costs you.
- Only the logs still on the PC are counted. By default, Claude Code deletes logs older than 30 days.
- Chats in the browser are not included.
- Other tools appear if ccusage recognizes them. Antigravity has been tested with real usage, Gemini CLI only with a sample log. Claude Code, Codex, Antigravity and Gemini CLI have their own name and color; the rest are grouped as "Other tools".

## License

[MIT](LICENSE). Daily data and costs come from ccusage, an independent project. This project is not affiliated with Anthropic.
