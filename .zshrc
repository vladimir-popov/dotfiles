zmodload zsh/zprof

export HOMEBREW_NO_AUTO_UPDATE=1
export HOMEBREW_NO_ANALYTICS=1

# Common paths:
export PROJECTS=$HOME'/Projects'
export CONFIGS_PATH=$HOME'/.config'
export LOCAL_PATH=$HOME'/.local'
export NVIM_PATH=$CONFIGS_PATH'/nvim'
export NVIM_PLUG=$LOCAL_PATH'/share/nvim/lazy'


alias v=nvim
alias vc="v -c \"normal '0\""
alias lg=lazygit
alias scli=scala-cli

# shorcuts for forgotten catacombs
alias zbr='zig build run -freference-trace=20'
alias zbt='zig build test -freference-trace=20'
alias zbe='zig build emulate'
alias zfm='zig fmt .'

# bindkey -l    --- to list all variants
# bindkey -M    --- to read key binds in specified scheme
#bindkey -v 

# custom git settings to manage dot files
# see https://www.atlassian.com/git/tutorials/dotfiles
# run on new machine:
# dot config --local status.showUntrackedFiles no
alias dot='git --git-dir=$HOME/.git_dot/ --work-tree=$HOME'
alias ld="lazygit -w $HOME -g $HOME/.git_dot/"

# file with aliases
if [[ -f "$HOME/.aliases" ]]; then . $HOME/.aliases; fi

if [[ -f "$HOME/.gemini_api_key" ]]; then . $HOME/.gemini_api_key; fi

# allow v to edit the command line (standard behaviour)
#autoload -Uz edit-command-line
#zle -N edit-command-line
bindkey '^v' edit-command-line

# Path to your oh-my-zsh installation.
export ZSH="$HOME/.oh-my-zsh"

# Set name of the theme to load --- if set to "random", it will
# load a random theme each time oh-my-zsh is loaded, in which case,
# to know which specific one was loaded, run: echo $RANDOM_THEME
# themes can be found here: .oh-my-zsh/themes/
# See https://github.com/robbyrussell/oh-my-zsh/wiki/Themes
# ZSH_THEME="avit"
# ZSH_THEME="eastwood"
# ZSH_THEME="af-magic"
# ZSH_THEME="kennethreitz"
# ZSH_THEME="nanotech"
# ZSH_THEME="common"
# avit, eastwood 
ZSH_THEME="dokwork"

# Set list of themes to pick from when loading at random
# Setting this variable when ZSH_THEME=random will cause zsh to load
# a theme from this variable instead of looking in ~/.oh-my-zsh/themes/
# If set to an empty array, this variable will have no effect.
# ZSH_THEME_RANDOM_CANDIDATES=( "robbyrussell" "agnoster" )

# Uncomment the following line to use case-sensitive completion.
# CASE_SENSITIVE="true"

# Uncomment the following line to use hyphen-insensitive completion.
# Case-sensitive completion must be off. _ and - will be interchangeable.
# HYPHEN_INSENSITIVE="true"

# Uncomment the following line to disable bi-weekly auto-update checks.
# DISABLE_AUTO_UPDATE="true"

# Uncomment the following line to automatically update without prompting.
# DISABLE_UPDATE_PROMPT="true"

# Uncomment the following line to change how often to auto-update (in days).
# export UPDATE_ZSH_DAYS=13

# Uncomment the following line if pasting URLs and other text is messed up.
# DISABLE_MAGIC_FUNCTIONS=true

# Uncomment the following line to disable colors in ls.
# DISABLE_LS_COLORS="true"

# Uncomment the following line to disable auto-setting terminal title.
# DISABLE_AUTO_TITLE="true"

# Uncomment the following line to enable command auto-correction.
# ENABLE_CORRECTION="true"

# Uncomment the following line to display red dots whilst waiting for completion.
# COMPLETION_WAITING_DOTS="true"

# Uncomment the following line if you want to disable marking untracked files
# under VCS as dirty. This makes repository status check for large repositories
# much, much faster.
DISABLE_UNTRACKED_FILES_DIRTY="true"

# Uncomment the following line if you want to change the command execution time
# stamp shown in the history command output.
# You can set one of the optional three formats:
# "mm/dd/yyyy"|"dd.mm.yyyy"|"yyyy-mm-dd"
# or set a custom format using the strftime function format specifications,
# see 'man strftime' for details.
# HIST_STAMPS="mm/dd/yyyy"

# Would you like to use another custom folder than $ZSH/custom?
# ZSH_CUSTOM=/path/to/new-custom-folder

# Which plugins would you like to load?
# Standard plugins can be found in ~/.oh-my-zsh/plugins/*
# Custom plugins may be added to ~/.oh-my-zsh/custom/plugins/
# Example format: plugins=(rails git textmate ruby lighthouse)
# Add wisely, as too many plugins slow down shell startup.
plugins=(git history docker docker-compose)

source $ZSH/oh-my-zsh.sh

# User configuration

# export MANPATH="/usr/local/man:$MANPATH"

# You may need to manually set your language environment
# export LANG=en_US.UTF-8

# Preferred editor for local and remote sessions
if [[ -n $SSH_CONNECTION ]]; then
  export EDITOR='nvim'
else
  export EDITOR='nvim'
fi

# Enable Ctrl-x-e to edit command line
autoload -U edit-command-line
# Emacs style
zle -N edit-command-line
bindkey '^v' edit-command-line

# Compilation flags
# export ARCHFLAGS="-arch x86_64"

# Set personal aliases, overriding those provided by oh-my-zsh libs,
# plugins, and themes. Aliases can be placed here, though oh-my-zsh
# users are encouraged to define aliases within the ZSH_CUSTOM folder.
# For a full list of active aliases, run `alias`.
#
# Example aliases
# alias zshconfig="mate ~/.zshrc"
# alias ohmyzsh="mate ~/.oh-my-zsh"

# Turn on manual configuration for `rg`
export RIPGREP_CONFIG_PATH=~/.ripgreprc

# ==================================================================================================
#                                         GCP configuration
# ==================================================================================================
export USE_GKE_GCLOUD_AUTH_PLUGIN=True
export KUBE_EDITOR="nvim"

if [ -x "$(command -v kubectl)" ]; then
   source <(kubectl completion zsh)
fi

# The next line updates PATH for the Google Cloud SDK.
if [ -f "$HOME/google-cloud-sdk/path.zsh.inc" ]; then . "$HOME/google-cloud-sdk/path.zsh.inc"; fi

# The next line enables shell command completion for gcloud.
if [ -f "$HOME/google-cloud-sdk/completion.zsh.inc" ]; then . "$HOME/google-cloud-sdk/completion.zsh.inc"; fi

# ==================================================================================================
#                                         FZF configuration
# ==================================================================================================
FZF_OPTS_INIT="--tmux 80%"
typeset -A fzf_themes
fzf_themes[macchiato]=" \
--color=bg+:#363A4F,bg:#24273A,spinner:#F4DBD6,hl:#ED8796 \
--color=fg:#CAD3F5,header:#ED8796,info:#C6A0F6,pointer:#F4DBD6 \
--color=marker:#B7BDF8,fg+:#CAD3F5,prompt:#C6A0F6,hl+:#ED8796 \
--color=selected-bg:#494D64 \
--color=border:#6E738D,label:#CAD3F5"
fzf_themes[latte]=" \
--color=bg+:#CCD0DA,bg:#EFF1F5,spinner:#DC8A78,hl:#D20F39 \
--color=fg:#4C4F69,header:#D20F39,info:#8839EF,pointer:#DC8A78 \
--color=marker:#7287FD,fg+:#4C4F69,prompt:#8839EF,hl+:#D20F39 \
--color=selected-bg:#BCC0CC \
--color=border:#9CA0B0,label:#4C4F69"
fzf_themes[mocha]=" \
--color=bg+:#313244,bg:#1E1E2E,spinner:#F5E0DC,hl:#F38BA8 \
--color=fg:#CDD6F4,header:#F38BA8,info:#CBA6F7,pointer:#F5E0DC \
--color=marker:#B4BEFE,fg+:#CDD6F4,prompt:#CBA6F7,hl+:#F38BA8 \
--color=selected-bg:#45475A \
--color=border:#6C7086,label:#CDD6F4"

export FZF_DEFAULT_COMMAND='fd --type file --follow --hidden --exclude .git'
export FZF_DEFAULT_OPTS=${FZF_OPTS_INIT}
# CTRL-Y to copy the command into clipboard using pbcopy
export FZF_CTRL_R_OPTS="
  --bind 'ctrl-y:execute-silent(echo -n {2..} | pbcopy)+abort'
  --color header:italic
  --header 'Press CTRL-Y to copy command into clipboard'"

# Print tree structure in the preview window
export FZF_ALT_C_OPTS="
  --walker-skip .git,node_modules,target
  --preview 'tree -C {}'"

[ -f ~/.fzf.zsh ] && source ~/.fzf.zsh

alias vzf='v "$(fzf)"'

source <(fzf --zsh)

# ==================================================================================================
#                                       Docker configuration
# ==================================================================================================

export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
export DOCKER_HOST="unix://${HOME}/.colima/docker.sock"

# ==================================================================================================
#                                       Pi configuration
# ==================================================================================================
if [[ -n ${PROJECTS:-} && -d "$PROJECTS/dash" ]]; then
  export PI_PROFILE=work  
  export LLM_PROVIDER=openrouter
  export LLM_MODEL=openai/gpt-6.2-sol
  # export LLM_MODEL=openai/gpt-6-luna
  export LLM_LOW_MODEL=openai/gpt-6-luna
  # export LLM_PROVIDER=openai-codex
  # export LLM_MODEL=gpt-6.2-sol
  # export LLM_LOW_MODEL=gpt-6-luna
else
  export PI_PROFILE=home  
  export LLM_PROVIDER=openai-codex
  export LLM_MODEL=gpt-6-luna
  export LLM_LOW_MODEL=gpt-6-luna
fi

alias p='pi --provider "$LLM_PROVIDER" --model "$LLM_MODEL" --thinking low'

# ==================================================================================================
#                                       Arduino configuration
# ==================================================================================================

export ARDUINO_DIR="$HOME/Library/Arduino15"
if [[ -d "$ARDUINO_DIR" ]]; then

# see https://github.com/tiberiusbrown/Ardens
export ARDENS_PATH="$PROJECTS/Arduino/Ardens"

# autocompletion for arduino-cli
# see https://arduino.github.io/arduino-cli/0.33/command-line-completion
if [[ -d "$HOME/completion_zsh" ]]; then
	fpath=($HOME/completion_zsh $fpath)
fi

fi

# ==================================================================================================
#                                      Playdate configuration
# ==================================================================================================

export PLAYDATE_SDK_PATH=$HOME/Developer/PlaydateSDK

# ==================================================================================================

# ==================================================================================================
#                                         nnn configuration
# ==================================================================================================

# Bookmarks: set environment variable NNN_BMS as a string of
# key_char:location pairs separated by semicolons (;):
NNN_BMS="c:$CONFIGS_PATH;l:$LOCAL_PATH;p:$PROJECTS;v:$NVIM_PATH;V:$NVIM_PLUG;n:$PROJECTS/nvim;P:$PLAYDATE_SDK_PATH;i:$HOME/.pi/agent;"
NNN_BMS+="A:$HOME/Library/Arduino15/packages/arduino/hardware/avr/1.8.6;z:$ZIG_HOME/lib/std;"

if [[ -d "$PROJECTS/dash" ]]; then
  B_DASH='d:'$PROJECTS'/dash;'
  B_DASH_WIKI='w:'$PROJECTS'/dash.wiki;'
  NNN_BMS="$NNN_BMS$B_DASH$B_DASH_WIKI"
fi

export NNN_BMS
export NNN_ARCHIVE="\\.(7z|bz2|gz|tar|tgz|zip|jar)$"
export NNN_OPENER="$HOME/.config/nnn/plugins/nuke"

# setup FIFO for preview feature
export NNN_FIFO='/tmp/nnn.fifo'

# useful plugins:
NNN_P_PWD='-!echo $(pwd -P)"/$nnn"'
NNN_P_OPEN='-!open $(pwd -P)"/$nnn"'
NNN_P_OPEN_PWD_IN_NVIM='-!nvim*'
NNN_P_ARD='-!'$ARDENS_PATH'/Ardens file=$(pwd -P)"/$nnn"'
NNN_P_HELP='-!echo "$NNN_PLUG"'
export NNN_PLUG="h:$NNN_P_HELP;f:fzcd;n:nuke;d:diffs;i:batview;v:$NNN_P_OPEN_PWD_IN_NVIM;p:preview-tui;c:$NNN_P_PWD;a:$NNN_P_ARD;o:$NNN_P_OPEN;z:autojump;"

# context colors [default: '4444' (blue)]
export NNN_COLORS='2354'

# color theme onedark
# https://github.com/jarun/nnn/wiki/Themes
BLK="04" CHR="04" DIR="04" EXE="00" REG="00" HARDLINK="00" SYMLINK="06" MISSING="00" ORPHAN="01" FIFO="0F" SOCK="0F" OTHER="02"
export NNN_FCOLORS="$BLK$CHR$DIR$EXE$REG$HARDLINK$SYMLINK$MISSING$ORPHAN$FIFO$SOCK$OTHER"

n ()
{

    # Block nesting of nnn in subshells
    if [ -n $NNNLVL ] && [ "${NNNLVL:-0}" -ge 1 ]; then
        echo "nnn is already running"
        return
    fi

    # The default behaviour is to cd on quit (nnn checks if NNN_TMPFILE is set)
    # To cd on quit only on ^G, remove the "export" as in:
    #     NNN_TMPFILE="${XDG_CONFIG_HOME:-$HOME/.config}/nnn/.lastd"
    # NOTE: NNN_TMPFILE is fixed, should not be modified
    # export NNN_TMPFILE="${XDG_CONFIG_HOME:-$HOME/.config}/nnn/.lastd"
    NNN_TMPFILE="${XDG_CONFIG_HOME:-$HOME/.config}/nnn/.lastd"

    # Unmask ^Q (, ^V etc.) (if required, see `stty -a`) to Quit nnn
    # stty start undef
    # stty stop undef
    # stty lwrap undef
    # stty lnext undef

    nnn -A "$@"

    if [ -f "$NNN_TMPFILE" ]; then
            . "$NNN_TMPFILE"
            rm -f "$NNN_TMPFILE" > /dev/null
    fi
}

# Function to convert milliseconds to duration format DDdHH:MM:SS.ms
duration() {
    local total_millis=$1

    local milliseconds=$((total_millis % 1000))
    local total_seconds=$((total_millis / 1000))
    local seconds=$((total_seconds % 60))
    local total_minutes=$((total_seconds / 60))
    local minutes=$((total_minutes % 60))
    local total_hours=$((total_minutes / 60))
    local hours=$((total_hours % 24))
    local days=$((total_hours / 24))

    # Use printf for consistent two-digit formatting for H, M, S, and three digits for ms
    printf "%dd%02d:%02d:%02d.%03d\n" "$days" "$hours" "$minutes" "$seconds" "$milliseconds"
}

# Function to convert bytes to human readable format
function bytes() {
    local i="${1:-0}.0" d="" s=1 S=("Bytes" "KB" "MB" "GB" "TB" "PB" "EB")
    while ((i > 1000 && s < ${#S[@]}-1)); do
        i=$((i / 1000))
        s=$((s + 1))
    done
    printf "%.2f %s\n" $i ${S[$s]}
}

# ======================== Global color schema ======================================================

theme() {
	case $1 in
		dark)
			# FZF_THEME=${fzf_themes[mocha]}
			FZF_THEME=
			CATPPUCCIN=macchiato
			;;
		light)
			FZF_THEME=${fzf_themes[latte]}
			CATPPUCCIN=latte
			;;
		*)
			echo "Usage: $funcstack[1] dark | light"
			return
			;;
	esac
	export GLOBAL_THEME=$1
	export FZF_DEFAULT_OPTS="${FZF_OPTS_INIT}${FZF_THEME}"
	tmux set-environment -g GLOBAL_THEME $1
	tmux set-environment -g CATPPUCCIN $CATPPUCCIN
	tmux source ~/.tmux.conf
	sed -i '' -E "2s/catppuccin-[a-z]+/catppuccin-$CATPPUCCIN/g" ~/.alacritty.toml
	sed -i '' -E "2s/catppuccin [a-z]+/catppuccin $CATPPUCCIN/g" ~/.config/ghostty/config
	
}

# ==================================================================================================

export BLOOP_JAVA_OPTS="-Xmx16G -XX:+UseZGC -Xss4m"

path=(
	$path
	"$HOME/.pyenv/bin"
	"$HOME/.local/bin"
	"$HOME/go/bin"
	"$HOME/.yarn/bin"
	"$HOME/.config/yarn/global/node_modules/.bin"
	"$HOME/.cargo/bin"
	"$ARDENS_PATH"
	"$PLAYDATE_SDK_PATH/bin"
	"$HOME/.zvm/self"
	"$HOME/.zvm/bin"
)
export PATH
eval "$(zoxide init zsh)"
