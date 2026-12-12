return {
    "georgeguimaraes/review.nvim",
    version = "*",
    dependencies = {
        "esmuellert/codediff.nvim",
        "MunifTanjim/nui.nvim",
    },
    event = "VeryLazy",
    cmd = { "ReviewSendToPi" },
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
        export = { clear_on_close = false }
    },
    -- Closing the export preview leaves review comments alone. Use the global
    -- :ReviewClearComments command when you're done with the comments and want
    -- to archive them without sending anything to Pi.
    --
    -- :ReviewSendToPi works from any buffer. It focuses Pi and pastes the
    -- current comments as a draft; edit them there and submit when ready.
    -- Once Pi confirms the paste, archive and clear the sent comments if
    -- unchanged. Reviewed-file marks are kept.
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

        vim.api.nvim_create_user_command("ReviewSendToPi", function()
            if pending then
                notify("Waiting for Pi to confirm the draft", vim.log.levels.WARN)
                return
            end
            store.load()
            if store.count() == 0 then
                notify("No review comments to send")
                return
            end
            local path = storage.get_storage_path()
            local saved_comments = path and storage.load()
            if not saved_comments or not vim.deep_equal(store.get_all_by_file(), saved_comments) then
                notify("Active comments do not match the saved comments for this repository", vim.log.levels.WARN)
                return
            end
            local loaded, pi = pcall(require, "pi-nvim")
            if not loaded or type(pi.paste_prompt) ~= "function" then
                notify("Pi draft integration is unavailable", vim.log.levels.ERROR)
                return
            end
            pending = true
            local ok, err = pcall(pi.paste_prompt, export.generate_markdown(), function(paste_err)
                pending = false
                if paste_err then
                    notify(paste_err .. "; comments kept", vim.log.levels.ERROR)
                    return
                end
                if storage.get_storage_path() ~= path or not vim.deep_equal(store.get_all_by_file(), saved_comments) then
                    notify("Draft pasted, but the active review changed; comments kept", vim.log.levels.WARN)
                    return
                end
                vim.cmd.ReviewClearComments()
            end)
            if not ok then
                pending = false
                notify(tostring(err) .. "; comments kept", vim.log.levels.ERROR)
            end
        end, { desc = "Paste review comments into Pi as a draft, then archive them" })
    end,
}
