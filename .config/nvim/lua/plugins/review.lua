return {
    "georgeguimaraes/review.nvim",
    version = "*",
    dependencies = {
        "esmuellert/codediff.nvim",
        "MunifTanjim/nui.nvim",
    },
    event = "VeryLazy",
    keys = {
        { "<leader>rr", "<cmd>Review<cr>",         desc = "Review working tree" },
        { "<leader>rc", "<cmd>Review commits<cr>", desc = "Review commits" },
        { "<leader>rb", "<cmd>Review branch<cr>",  desc = "Review branch" },
        { "<leader>rn", ":Review note<cr>",        mode = { "n", "v" },            desc = "Review: note here" },
        { "<leader>re", "<cmd>Review edit<cr>",    desc = "Review: edit comment" },
        { "<leader>rd", "<cmd>Review delete<cr>",  desc = "Review: delete comment" },
        { "<leader>rx", "<cmd>Review export<cr>",  desc = "Review: export" },
    },
    opts = {
        explorer = {
            view_mode = "tree",
            flatten_dirs = false,
        },
        export = { clear_on_close = false }
    },
    -- Closing the export preview leaves review comments alone. Use the global
    -- :ReviewClearComments command when you're done with the comments and want
    -- to archive them without sending anything to Pi.
    --
    -- To send comments to Pi, open the preview with C or :Review export and
    -- run :ReviewSendToPi there. It sends the Markdown you previewed and only
    -- archives the comments once Pi accepts the prompt and the active review
    -- still matches the snapshot. Both commands preserve reviewed-file marks.
    config = function(_, opts)
        require("review").setup(opts)
        local export = require("review.export")
        local storage = require("review.storage")
        local store = require("review.store")
        local pending = false

        local function notify(message, level)
            vim.notify(message, level or vim.log.levels.INFO, { title = "review.nvim" })
        end

        -- Archive the saved comments only if they match the active review.
        -- Replace the live file with an empty store before clearing in-memory
        -- comments and their marks. Keep reviewed-file marks intact.
        local function archive_comments(path)
            if not path or not vim.deep_equal(store.get_all_by_file(), storage.load()) then
                return nil, "Active comments do not match the saved comments for this repository"
            end
            local archive = storage.archive()
            if not archive then
                return nil, "Could not archive review comments; nothing cleared"
            end
            -- Keep an empty live store so the plugin won't re-import legacy branch comments.
            local ok, result = pcall(vim.fn.writefile, { "{}" }, path)
            if not ok or result ~= 0 then
                local restored = vim.uv.fs_rename(archive, path)
                return nil,
                    restored and "Could not reset comment storage; comments restored"
                    or ("Could not reset comment storage; comments are in " .. archive)
            end
            store.reset()
            require("review.marks").clear_all() -- Comment extmarks, not reviewed-file marks.
            return true
        end

        -- Global command to archive and clear the current review's comments
        -- without sending them to Pi or clearing reviewed-file marks.
        vim.api.nvim_create_user_command("ReviewClearComments", function()
            store.load()
            if store.count() == 0 then
                notify("No review comments to clear")
                return
            end
            local ok, err = archive_comments(storage.get_storage_path())
            if not ok then
                notify(err, vim.log.levels.ERROR)
                return
            end
            notify("Review comments archived; reviewed-file marks kept")
        end, { desc = "Archive review comments without clearing reviewed-file marks" })

        -- C and :Review export both open the preview through to_clipboard().
        -- Let the original function open it as usual, then add :ReviewSendToPi
        -- only to the new preview buffer. The normal export behavior is unchanged.
        -- on_export is not a preview-open hook: q also calls it before closing.
        local to_clipboard = export.to_clipboard
        export.to_clipboard = function()
            local previous = vim.api.nvim_get_current_buf()
            to_clipboard()
            local buf = vim.api.nvim_get_current_buf()
            if buf == previous or vim.bo[buf].bufhidden ~= "wipe" or store.count() == 0 then
                return
            end
            local loaded, pi = pcall(require, "pi-nvim")
            if not loaded or type(pi.submit_prompt) ~= "function" then
                return
            end
            local function preview_text()
                return table.concat(vim.api.nvim_buf_get_lines(buf, 0, -1, false), "\n")
            end
            local path = storage.get_storage_path()
            local comments = vim.deepcopy(store.get_all_by_file())
            local markdown = preview_text()
            if markdown ~= export.generate_markdown() then
                return
            end
            local accepted = false
            local function is_current()
                return path
                    and storage.get_storage_path() == path
                    and vim.deep_equal(comments, store.get_all_by_file())
                    and vim.deep_equal(comments, storage.load())
            end
            -- Preview-only command to send this Markdown to Pi. Archive the
            -- comments only after Pi confirms receipt and the review still matches.
            vim.api.nvim_buf_create_user_command(buf, "ReviewSendToPi", function()
                if accepted or pending then
                    notify(
                        accepted and "Pi already accepted this preview" or "Waiting for Pi to confirm submission",
                        vim.log.levels.WARN
                    )
                    return
                end
                if not is_current() or markdown ~= preview_text() or markdown ~= export.generate_markdown() then
                    notify("Review preview is stale; reopen it with C", vim.log.levels.WARN)
                    return
                end
                pending = true
                pi.submit_prompt(markdown, function(err)
                    pending = false
                    if err then
                        notify(err .. "; comments kept", vim.log.levels.ERROR)
                        return
                    end
                    accepted = true
                    if not is_current() then
                        notify(
                            "Pi accepted the comments, but the active review changed; nothing archived",
                            vim.log.levels.WARN
                        )
                        return
                    end
                    local ok, archive_err = archive_comments(path)
                    if not ok then
                        notify("Pi accepted the comments, but cleanup failed: " .. archive_err, vim.log.levels.ERROR)
                        return
                    end
                    notify("Pi accepted the comments; archived and reviewed-file marks kept")
                end)
            end, { desc = "Send this review preview to Pi and archive its comments on confirmation" })
        end
    end,
}
