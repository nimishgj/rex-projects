# Sourced by an interactive zsh (src/open.ts), so the user's own `claude` and `pi` functions and aliases apply.
# This must stay a sourced file with one command per line: in `zsh -c "..."`, suspending a function ends the shell.
rp_agent=$RP_AGENT rp_flag=$RP_FLAG rp_id=$RP_ID
cd -- "$RP_DIR" || return
unset RP_AGENT RP_FLAG RP_ID RP_DIR RP_RUN RP_NODE RP_BIN RP_REX RP_PINNED
[[ $rp_agent == claude ]] && claude "$rp_flag" "$rp_id"
[[ $rp_agent == pi ]] && pi "$rp_flag" "$rp_id"
# Ctrl-Z would leave the agent stopped with no prompt to bring it back, so continue it at once.
while [[ -n ${jobstates[(R)suspended*]} ]]; do fg >/dev/null || sleep 0.2; done
