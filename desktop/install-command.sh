
# Install the arbe command on Linux after MyGo installs the app.
if [ "$(uname -s)" = Linux ]; then
	case "${1:-}" in
	-h | --help | --uninstall) ;;
	*) "$app_dir/$name" --install-command ;;
	esac
fi
